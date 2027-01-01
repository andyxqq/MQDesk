package storage

import (
	"context"
	"strings"
	"testing"
	"time"

	"mqdesk/internal/mqtt"
)

func TestArchiveHealthRecovery(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, id := range []string{"a", "b"} {
		if err := s.SaveProfile(Settings{ID: id}, ""); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec(`CREATE TRIGGER reject_b BEFORE INSERT ON messages WHEN NEW.profile_id='b' BEGIN SELECT RAISE(ABORT,'reject b'); END`); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UnixMilli()
	// Pin the batch boundary so the failure rolls back both earlier rows.
	if err := s.insertMessages([]pendingMessage{
		{profile: "a", timestamp: now}, {profile: "a", timestamp: now},
		{profile: "deleted", timestamp: now}, {profile: "b", timestamp: 1}, {profile: "b", timestamp: now},
		{profile: "deleted", timestamp: now},
	}); err == nil {
		t.Fatal("expected rollback")
	}
	h := s.ArchiveHealth("a")
	if h.Failed != 3 || h.ProfileFailed != 2 || h.Committed != 0 || h.LastSuccess != 0 || !strings.Contains(h.LastError, "reject b") || h.LastErrorAt == 0 {
		t.Fatalf("%+v", h)
	}
	s.AcknowledgeArchiveError(h.Failed)
	if ack := s.ArchiveHealth("deleted"); !ack.WriteFailed || ack.LastError != "" || ack.Failed != 3 || ack.ProfileFailed != 0 {
		t.Fatalf("acknowledged before recovery: %+v", ack)
	}
	if _, err := s.db.Exec("PRAGMA query_only=ON"); err != nil {
		t.Fatal(err)
	}
	s.RecordMessage("b", mqtt.Message{})
	err = s.flushMessages()
	failed := s.ArchiveHealth("b")
	if err == nil || !failed.WriteFailed || failed.LastError != err.Error() || failed.Failed != 4 || failed.ProfileFailed != 2 || failed.DatabaseBytes <= 0 {
		t.Fatalf("%+v %v", failed, err)
	}
	if _, err := s.db.Exec("PRAGMA query_only=OFF"); err != nil {
		t.Fatal(err)
	}
	s.RecordMessage("a", mqtt.Message{})
	rows, err := s.Messages("a", MessageQuery{Limit: 10})
	if err != nil || len(rows) != 1 {
		t.Fatalf("rows=%d err=%v", len(rows), err)
	}
	s.AcknowledgeArchiveError(h.Failed)
	h = s.ArchiveHealth("a")
	if h.WriteFailed || h.LastError != failed.LastError || h.LastSuccess == 0 || h.Committed != 1 || h.Failed != 4 {
		t.Fatalf("%+v", h)
	}
	s.AcknowledgeArchiveError(h.Failed)
	if err := s.ClearMessages("a"); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveMessagePolicy(MessagePolicy{Limit: 10}); err != nil {
		t.Fatal(err)
	}
	s.RecordMessage("a", mqtt.Message{})
	h = s.ArchiveHealth("a")
	if h.Enabled || h.WriteFailed || h.LastError != "" || h.LastErrorAt != 0 || h.Failed != 4 || h.Committed != 1 || h.Queued != 0 {
		t.Fatalf("%+v", h)
	}
}

func TestArchiveHealthThresholds(t *testing.T) {
	var h archiveHealth
	start := time.Now()
	for _, step := range []struct {
		ms, n int
		want  bool
	}{
		{0, 81, false}, {1999, 81, false}, {1999, 80, false}, {2000, 81, false}, {3999, 81, false}, {4000, 81, true}, {5000, 50, true}, {5001, 49, false},
	} {
		h.updateQueue(step.n, 100, start.Add(time.Duration(step.ms)*time.Millisecond))
		if h.Backlogged != step.want {
			t.Fatalf("step %+v", step)
		}
	}
}

func TestArchiveHealthBackpressureAndClose(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.SaveProfile(Settings{ID: "a"}, ""); err != nil {
		t.Fatal(err)
	}
	conn, err := s.db.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	// First full batch waits on the only DB connection.
	capacity := cap(s.queue)
	for i := 0; i < 256+capacity; i++ {
		s.RecordMessage("a", mqtt.Message{})
	}
	closed := make(chan error, 1)
	go func() { closed <- s.Close() }()
	snapshot := make(chan ArchiveHealth, 1)
	go func() { snapshot <- s.ArchiveHealth("a") }()
	select {
	case h := <-snapshot:
		if h.Queued != capacity || h.Capacity != capacity || h.Backlogged {
			t.Fatalf("%+v", h)
		}
	case <-time.After(time.Second):
		t.Fatal("snapshot blocked on flush")
	}
	select {
	case err := <-closed:
		t.Fatalf("closed before drain: %v", err)
	case <-time.After(2 * time.Second):
	}
	if !s.ArchiveHealth("a").Backlogged {
		t.Fatal("full queue not reported")
	}
	conn.Close()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("close blocked")
	}
	h := s.ArchiveHealth("a")
	if h.Backlogged || h.Queued != 0 || h.Committed != int64(256+capacity) || h.Failed != 0 {
		t.Fatalf("%+v", h)
	}
}
