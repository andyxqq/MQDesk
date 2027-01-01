package storage

import (
	"os"
	"sync"
	"time"
)

type ArchiveHealth struct {
	Enabled       bool   `json:"enabled"`
	Queued        int    `json:"queued"`
	Capacity      int    `json:"capacity"`
	Backlogged    bool   `json:"backlogged"`
	Committed     int64  `json:"committed"`
	Failed        int64  `json:"failed"`
	ProfileFailed int64  `json:"profileFailed"`
	WriteFailed   bool   `json:"writeFailed"`
	LastSuccess   int64  `json:"lastSuccess"`
	LastError     string `json:"lastError"`
	LastErrorAt   int64  `json:"lastErrorAt"`
	DatabaseBytes int64  `json:"databaseBytes"`
	FreeBytes     int64  `json:"freeBytes"`
}

// Never hold mu across a channel operation, disk access or SQLite call.
// messageMu may be held by a producer blocked on a full queue.
type archiveHealth struct {
	mu sync.Mutex
	ArchiveHealth
	queue     <-chan pendingMessage
	highSince time.Time
	failures  map[string]int64
}

func (h *archiveHealth) observeQueue() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.updateQueue(len(h.queue), cap(h.queue), time.Now())
}

func (h *archiveHealth) updateQueue(n, capacity int, now time.Time) {
	h.Queued, h.Capacity = n, capacity
	if !h.highSince.IsZero() && now.Sub(h.highSince) >= 2*time.Second {
		h.Backlogged = true
	}
	if n*5 <= capacity*4 {
		h.highSince = time.Time{}
	} else if h.highSince.IsZero() {
		h.highSince = now
	}
	if n*2 < capacity {
		h.Backlogged = false
	}
}

func (h *archiveHealth) recordBatch(batch []pendingMessage, err error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	var count int64
	for _, item := range batch {
		if item.profile == "" {
			continue
		}
		count++
		if err != nil {
			h.failures[item.profile]++
		}
	}
	if count == 0 {
		return
	}
	h.WriteFailed = err != nil
	if err != nil {
		h.Failed += count
		h.LastError = err.Error()
		h.LastErrorAt = time.Now().UnixMilli()
	} else {
		h.Committed += count
		h.LastSuccess = time.Now().UnixMilli()
	}
}

// A stale dialog must not dismiss a newer failure.
func (s *Store) AcknowledgeArchiveError(failed int64) {
	h := &s.health
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.Failed == failed {
		h.LastError = ""
		h.LastErrorAt = 0
	}
}

func (s *Store) ArchiveHealth(profileID string) ArchiveHealth {
	h := &s.health
	h.mu.Lock()
	h.updateQueue(len(h.queue), cap(h.queue), time.Now())
	snapshot := h.ArchiveHealth
	snapshot.ProfileFailed = h.failures[profileID]
	h.mu.Unlock()

	snapshot.FreeBytes = freeDiskBytes(s.dir)
	path, err := s.DatabasePath()
	if err != nil {
		snapshot.DatabaseBytes = -1
		return snapshot
	}
	for _, suffix := range []string{"", "-wal", "-shm"} {
		info, err := os.Stat(path + suffix)
		if suffix != "" && os.IsNotExist(err) {
			continue
		}
		if err != nil {
			snapshot.DatabaseBytes = -1
			break
		}
		snapshot.DatabaseBytes += info.Size()
	}
	return snapshot
}
