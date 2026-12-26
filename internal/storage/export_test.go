package storage

import (
	"context"
	"encoding/json"
	"mqdesk/internal/mqtt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func archiveStore(t testing.TB) *Store {
	t.Helper()
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
	})
	if err = s.SaveProfile(Settings{ID: "a"}, ""); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestArchiveExport(t *testing.T) {
	s := archiveStore(t)
	path := filepath.Join(t.TempDir(), "out")
	for i := 0; i < 500; i++ {
		s.RecordMessage("a", mqtt.Message{Topic: "regular", Binary: []byte{0, 255, 65}})
	}
	s.RecordMessage("a", mqtt.Message{Topic: "=unique", Text: `=1+2,"hi"`, Sent: true})
	n, err := s.ExportMessages(t.Context(), "a", MessageQuery{Before: 1}, path, false)
	if err != nil || n != 501 {
		t.Fatal(n, err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var rows []exportRow
	if err = json.Unmarshal(data, &rows); err != nil || len(rows) != 501 || rows[0].Direction != "tx" || rows[500].Payload != "AP9B" {
		t.Fatal(len(rows), err)
	}
	n, err = s.ExportMessages(t.Context(), "a", MessageQuery{Topic: "unique"}, path, true)
	data, readErr := os.ReadFile(path)
	if n != 1 || err != nil || readErr != nil || !strings.Contains(string(data), `"'=1+2,""hi"""`) || !strings.Contains(string(data), `"'=unique"`) {
		t.Fatal(n, err, readErr, string(data))
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err = s.ExportMessages(ctx, "a", MessageQuery{}, path, false); err == nil {
		t.Fatal("ignored cancellation")
	}
	if n, err = s.ExportMessages(t.Context(), "a", MessageQuery{Topic: "absent"}, path, false); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	after, err := os.ReadFile(path)
	if err != nil || string(after) != string(data) {
		t.Fatal("destination changed", err)
	}
}

func TestArchiveBytePagination(t *testing.T) {
	s := archiveStore(t)
	payload := strings.Repeat("x", 9<<20)
	for i := 0; i < 2; i++ {
		s.RecordMessage("a", mqtt.Message{Text: payload})
	}
	rows, err := s.Messages("a", MessageQuery{export: true, Limit: 500})
	if err != nil || len(rows) != 1 {
		t.Fatal(len(rows), err)
	}
	n, err := s.ExportMessages(t.Context(), "a", MessageQuery{}, filepath.Join(t.TempDir(), "out"), true)
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
}

func BenchmarkArchiveWrite(b *testing.B) {
	s := archiveStore(b)
	msg := mqtt.Message{Topic: "test", Text: strings.Repeat("x", 1024)}
	for i := 0; i < 10000; i++ {
		s.RecordMessage("a", msg)
	}
	if err := s.flushMessages(); err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		s.RecordMessage("a", msg)
	}
	if err := s.flushMessages(); err != nil {
		b.Fatal(err)
	}
	b.ReportMetric(float64(b.N)/b.Elapsed().Seconds(), "messages/s")
}

func BenchmarkArchiveSearchContention(b *testing.B) {
	s := archiveStore(b)
	for i := 0; i < 10000; i++ {
		s.RecordMessage("a", mqtt.Message{Topic: "test", Text: strings.Repeat("x", 1024)})
	}
	if err := s.flushMessages(); err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	var blocked time.Duration
	for i := 0; i < b.N; i++ {
		done := make(chan error, 1)
		go func() { _, err := s.Messages("a", MessageQuery{Limit: 1, Regex: true, Topic: "absent"}); done <- err }()
		time.Sleep(5 * time.Millisecond)
		start := time.Now()
		s.RecordMessage("a", mqtt.Message{Topic: "write"})
		if err := s.flushMessages(); err != nil {
			b.Fatal(err)
		}
		blocked += time.Since(start)
		if err := <-done; err != nil {
			b.Fatal(err)
		}
	}
	b.ReportMetric(float64(blocked.Microseconds())/float64(b.N)/1000, "write-ms/op")
}
