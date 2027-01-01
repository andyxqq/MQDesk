package storage

import (
	"context"
	"encoding/json"
	"errors"
	"mqdesk/internal/mqtt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestArchiveSearchSnapshot(t *testing.T) {
	s := archiveStore(t)
	now := time.Now()
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.Local).UnixMilli()
	const topic = "A/'%_"
	for _, m := range []mqtt.Message{
		{Timestamp: midnight - 2, Topic: topic, Text: "hit"},
		{Timestamp: midnight - 1, Topic: topic, Text: "hit"},
		{Timestamp: midnight, Topic: topic, Text: "skip hit"},
		{Timestamp: midnight, Topic: "a/'%_", Text: "hit"},
		{Timestamp: midnight, Topic: topic + "/more", Text: "hit"},
		{Timestamp: midnight, Topic: topic, Text: "hit", Sent: true},
		{Timestamp: midnight + 1, Topic: topic, Binary: []byte("HIT\x00")},
		{Timestamp: midnight + 2, Topic: topic, Text: "hit"},
	} {
		s.RecordMessage("a", m)
	}
	q := MessageQuery{ExactTopic: topic, Topic: "^hit", Regex: true, Exclude: "skip", From: midnight - 1, To: midnight + 1, Direction: "rx", Limit: 1}
	for _, stamp := range []int64{midnight + 1, midnight - 1} {
		rows, err := s.Messages("a", q)
		if err != nil || len(rows) != 1 || rows[0].Timestamp != stamp {
			t.Fatalf("page: %+v %v", rows, err)
		}
		q.Before = rows[0].ID
	}
	if rows, err := s.Messages("a", q); err != nil || len(rows) != 0 {
		t.Fatalf("extra page: %+v %v", rows, err)
	}
	path := filepath.Join(t.TempDir(), "messages.json")
	count, err := s.ExportMessages(t.Context(), "a", q, path, false)
	if err != nil || count != 2 {
		t.Fatalf("export: %d %v", count, err)
	}
	data, err := os.ReadFile(path)
	var exported []exportRow
	if err != nil || json.Unmarshal(data, &exported) != nil || len(exported) != 2 || exported[0].Encoding != "base64" || exported[1].Payload != "hit" {
		t.Fatalf("export: %s %v", data, err)
	}
	q.Before = 0
	q.Limit = 50
	q.ExactTopic = ""
	q.ExcludedTopics = []string{topic, topic + "/more"}
	if rows, err := s.Messages("a", q); err != nil || len(rows) != 1 || rows[0].Topic != "a/'%_" {
		t.Fatalf("exclusion: %+v %v", rows, err)
	}
}

func TestArchiveCancelExportDuringQuery(t *testing.T) {
	s := archiveStore(t)
	reader, err := s.archiveReader.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	path := filepath.Join(t.TempDir(), "existing.json")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	waits := s.archiveReader.Stats().WaitCount
	go func() {
		_, err := s.ExportMessages(ctx, "a", MessageQuery{Topic: "needle"}, path, false)
		done <- err
	}()
	deadline := time.Now().Add(2 * time.Second)
	for s.archiveReader.Stats().WaitCount == waits {
		if time.Now().After(deadline) {
			t.Fatal("export never reached reader")
		}
		time.Sleep(time.Millisecond)
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("export did not cancel while waiting for reader")
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "original" {
		t.Fatalf("destination changed: %s %v", data, err)
	}
}

func TestArchiveCancelFlush(t *testing.T) {
	s := &Store{queue: make(chan pendingMessage, 1)}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan error, 1)
	go func() { _, err := s.MessagesContext(ctx, "a", MessageQuery{Limit: 1}); result <- err }()
	marker := <-s.queue
	cancel()
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("cancel did not interrupt flush")
	}
	// Replay the abandoned marker immediately after a failing write. The next
	// reader must still receive the error, and the writer must keep running.
	store := archiveStore(t)
	if _, err := store.db.Exec("PRAGMA query_only=ON"); err != nil {
		t.Fatal(err)
	}
	store.RecordMessage("a", mqtt.Message{Text: "not committed"})
	store.queue <- marker
	if err := store.flushMessages(); err == nil {
		t.Fatal("canceled read consumed the write error")
	}
	if err := store.flushMessages(); err != nil {
		t.Fatalf("write error delivered twice: %v", err)
	}
}
