package storage

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"mqdesk/internal/mqtt"
)

func TestPendingRestoreDoesNotBlockClear(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	// Hold the only reader so clearing races a deterministic slow restore.
	reader, err := s.archiveReader.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := s.MessagesContext(ctx, "a", MessageQuery{Startup: true, Live: true, Limit: 500})
		done <- err
	}()
	deadline := time.Now().Add(2 * time.Second)
	for s.archiveReader.Stats().WaitCount == 0 {
		if time.Now().After(deadline) {
			t.Fatal("restore did not reach reader")
		}
		time.Sleep(time.Millisecond)
	}
	cleared := make(chan error, 1)
	go func() { cleared <- s.ClearLiveMessages("a") }()
	select {
	case err := <-cleared:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("clear blocked behind pending restore")
	}
	cancel()
	select {
	case err := <-done:
		if err != context.Canceled {
			t.Fatalf("cancelled restore: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("cancelled restore still waiting for reader")
	}
}

func TestStartupSnapshot(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SaveProfile(Settings{ID: "a"}, ""); err != nil {
		t.Fatal(err)
	}
	msg := mqtt.Message{Timestamp: time.Now().UnixMilli(), Topic: "same", Text: "same"}
	s.RecordMessage("a", msg)
	s.RecordMessage("a", msg)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.BeginWorkspace(); err != nil {
		t.Fatal(err)
	}
	s.RecordMessage("a", msg)
	var q MessageQuery
	if err := json.Unmarshal([]byte(`{"live":true,"startup":true,"limit":500}`), &q); err != nil {
		t.Fatal(err)
	}
	rows, err := s.Messages("a", q)
	if err != nil || len(rows) != 2 || rows[0].ID == rows[1].ID {
		t.Fatalf("startup rows: %v, %v", rows, err)
	}
	if all, err := s.Messages("a", MessageQuery{Live: true, Limit: 500}); err != nil || len(all) != 3 {
		t.Fatalf("live rows: %v, %v", all, err)
	}
	s.RecordMessage("a", msg) // Still queued when the WebView reloads.
	if err := s.BeginWorkspace(); err != nil {
		t.Fatal(err)
	}
	s.RecordMessage("a", msg)
	if rows, err := s.Messages("a", q); err != nil || len(rows) != 4 {
		t.Fatalf("reload rows: %v, %v", rows, err)
	}
	if err := s.ClearLiveMessages("a"); err != nil {
		t.Fatal(err)
	}
	if rows, err := s.Messages("a", q); err != nil || len(rows) != 0 {
		t.Fatalf("after clear: %v, %v", rows, err)
	}
}

func TestMessages(t *testing.T) {
	dir := t.TempDir()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	s, err := Open(dir)
	check(err)
	defer func() { check(s.Close()) }()
	for _, id := range []string{"a", "b"} {
		check(s.SaveProfile(Settings{ID: id}, ""))
	}
	p, err := s.GetMessagePolicy()
	check(err)
	if p != (MessagePolicy{true, 10000, 30}) {
		t.Fatal(p)
	}
	for _, invalid := range []MessagePolicy{{true, 0, 1}, {true, 100001, 1}, {true, 1, -1}, {true, 1, 3651}} {
		if s.SaveMessagePolicy(invalid) == nil {
			t.Fatal(invalid)
		}
	}
	stamp := time.Now().Add(-time.Hour).UnixMilli()
	s.RecordMessage("a", mqtt.Message{Timestamp: stamp})
	saved, err := s.Messages("a", MessageQuery{Limit: 1})
	check(err)
	if len(saved) != 1 || saved[0].Timestamp != stamp {
		t.Fatal(saved)
	}
	check(s.ClearMessages("a"))
	p.Days = 0
	check(s.SaveMessagePolicy(p))
	s.RecordMessage("a", mqtt.Message{Topic: "ax1", Text: "你好"})
	s.RecordMessage("a", mqtt.Message{Topic: "a%1", Binary: []byte{0, 255, 65}, Sent: true, QoS: 2, Retain: true})
	s.RecordMessage("b", mqtt.Message{Topic: "other"})
	check(s.Close())
	s, err = Open(dir)
	check(err)
	got, err := s.GetMessagePolicy()
	check(err)
	if got != p {
		t.Fatal(got)
	}
	read := func(id string, q MessageQuery, n int) []Message {
		t.Helper()
		rows, err := s.Messages(id, q)
		check(err)
		if rows == nil || len(rows) != n {
			t.Fatalf("%+v: got %v want %d", q, rows, n)
		}
		return rows
	}
	all := MessageQuery{Limit: 500, Direction: "all"}
	live := MessageQuery{Limit: 500, Live: true}
	read("a", live, 2)
	check(s.ClearLiveMessages("a"))
	check(s.Close())
	s, err = Open(dir)
	check(err)
	read("a", live, 0)
	read("b", live, 1)
	s.RecordMessage("b", mqtt.Message{Topic: "before"})
	check(s.ClearLiveMessages("b"))
	s.RecordMessage("b", mqtt.Message{Topic: "other"})
	read("b", live, 1)
	rows := read("a", all, 2)
	m := rows[0]
	data, err := json.Marshal(m)
	check(err)
	if !strings.Contains(string(data), `"binary":"AP9B"`) || m.Size != 3 || !m.Retain || m.QoS != 2 || !m.Sent || m.Timestamp < time.Now().Add(-time.Minute).UnixMilli() {
		t.Fatal(string(data))
	}
	read("a", MessageQuery{Limit: 5, Topic: "%", Direction: "tx", From: m.Timestamp, To: m.Timestamp}, 1)
	read("a", MessageQuery{Limit: 5, Topic: "%"}, 1)
	read("a", MessageQuery{Limit: 5, Topic: "你好"}, 1)
	read("a", MessageQuery{Limit: 5, Topic: "A", MatchCase: true}, 1)
	read("a", MessageQuery{Limit: 5, Topic: "a", MatchCase: false}, 2)
	read("a", MessageQuery{Limit: 5, Topic: `a[x%]\d`, Regex: true}, 2)
	read("a", MessageQuery{Limit: 5, Topic: `AX\d`, Regex: true, MatchCase: false}, 1)
	read("a", MessageQuery{Limit: 5, Topic: `AX\d`, Regex: true, MatchCase: true}, 0)
	read("a", MessageQuery{Limit: 5, Exclude: "你好"}, 1)
	read("a", MessageQuery{Limit: 5, Exclude: "你好", MatchCase: true}, 1)
	read("a", MessageQuery{Limit: 5, Topic: "a", Exclude: "你.", Regex: true}, 1)
	if _, err := s.Messages("a", MessageQuery{Limit: 5, Topic: "[", Regex: true}); err == nil {
		t.Fatal("expected invalid search regex error")
	}
	if _, err := s.Messages("a", MessageQuery{Limit: 5, Exclude: "[", Regex: true}); err == nil {
		t.Fatal("expected invalid exclude regex error")
	}
	read("a", MessageQuery{Limit: 5, From: m.Timestamp + 1}, 0)
	read("a", MessageQuery{Limit: 5, To: rows[1].Timestamp - 1}, 0)
	prev := read("a", MessageQuery{Limit: 5, Before: m.ID}, 1)[0]
	if prev.Text != "你好" || prev.Size != 6 {
		t.Fatal(prev)
	}
	read("a", MessageQuery{Limit: 5, Direction: "rx"}, 1)
	read("a", MessageQuery{Limit: 1}, 1)
	_, err = s.db.Exec(`UPDATE messages SET timestamp=1 WHERE id=?`, prev.ID)
	check(err)
	p.Days = 1
	check(s.SaveMessagePolicy(p))
	read("a", all, 1)
	p.Limit = 2
	check(s.SaveMessagePolicy(p))
	for i := 0; i < 520; i++ {
		s.RecordMessage("a", mqtt.Message{Topic: "new"})
	}
	read("a", all, 2)
	p.Enabled = false
	p.Limit = 1
	check(s.SaveMessagePolicy(p))
	s.RecordMessage("a", mqtt.Message{Topic: "disabled"})
	if read("a", all, 1)[0].Topic != "new" {
		t.Fatal("recorded while disabled")
	}
	p.Enabled = true
	check(s.SaveMessagePolicy(p))
	s.RecordMessage("a", mqtt.Message{Topic: "pending"})
	check(s.ClearMessages("a"))
	read("a", all, 0)
	s.RecordMessage("a", mqtt.Message{Topic: "after clear"})
	read("a", all, 1)
	read("b", all, 1)
	s.RecordMessage("b", mqtt.Message{Topic: "pending"})
	check(s.DeleteProfile("b"))
	s.RecordMessage("b", mqtt.Message{Topic: "late"})
	read("b", all, 0)
}
