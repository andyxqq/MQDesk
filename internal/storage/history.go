package storage

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

type HistoryEntry struct {
	ID        int64  `json:"id"`
	ProfileID string `json:"profileId"`
	Topic     string `json:"topic"`
	Payload   string `json:"payload"`
	Format    string `json:"format"`
	QoS       byte   `json:"qos"`
	Retain    bool   `json:"retain"`
	SentAt    int64  `json:"sentAt"`
}

func (h *HistoryEntry) normalize() error {
	h.ProfileID = strings.TrimSpace(h.ProfileID)
	if h.ProfileID == "" {
		return fmt.Errorf("历史记录所属连接不能为空")
	}
	if h.Topic == "" || strings.ContainsAny(h.Topic, "+#\x00") {
		return fmt.Errorf("历史记录主题不能为空或包含通配符")
	}
	if h.Format != "JSON" && h.Format != "Text" {
		return fmt.Errorf("历史记录格式必须是 JSON 或 Text")
	}
	if h.QoS > 2 {
		return fmt.Errorf("历史记录 QoS 必须在 0 到 2 之间")
	}
	if h.SentAt <= 0 {
		h.SentAt = time.Now().UnixMilli()
	}
	return nil
}

func (s *Store) PublishHistory(profileID string) ([]HistoryEntry, error) {
	preferences, err := s.GetPreferences()
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`
		SELECT id, profile_id, topic, payload, format, qos, retain, sent_at
		FROM publish_history
		WHERE profile_id = ?
		ORDER BY sent_at DESC, id DESC
		LIMIT ?`, profileID, preferences.HistoryLimit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := []HistoryEntry{}
	for rows.Next() {
		var entry HistoryEntry
		if err := rows.Scan(
			&entry.ID,
			&entry.ProfileID,
			&entry.Topic,
			&entry.Payload,
			&entry.Format,
			&entry.QoS,
			&entry.Retain,
			&entry.SentAt,
		); err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}
	return entries, rows.Err()
}

func (s *Store) AddPublishHistory(entry HistoryEntry) (HistoryEntry, error) {
	if err := entry.normalize(); err != nil {
		return HistoryEntry{}, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return HistoryEntry{}, err
	}
	defer tx.Rollback()
	limit := DefaultHistoryLimit
	var stored int
	err = tx.QueryRow(`SELECT history_limit FROM preferences WHERE id = 1`).Scan(&stored)
	if err == nil {
		limit = stored
		if limit < MinHistoryLimit || limit > MaxHistoryLimit {
			limit = DefaultHistoryLimit
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return HistoryEntry{}, err
	}
	result, err := tx.Exec(`
		INSERT INTO publish_history
			(profile_id, topic, payload, format, qos, retain, sent_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		entry.ProfileID,
		entry.Topic,
		entry.Payload,
		entry.Format,
		entry.QoS,
		entry.Retain,
		entry.SentAt,
	)
	if err != nil {
		return HistoryEntry{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return HistoryEntry{}, err
	}
	entry.ID = id
	if err := pruneProfileHistory(tx, entry.ProfileID, limit); err != nil {
		return HistoryEntry{}, err
	}
	if err := tx.Commit(); err != nil {
		return HistoryEntry{}, err
	}
	return entry, nil
}

func pruneHistoryAll(exec interface {
	Exec(query string, args ...any) (sql.Result, error)
}, limit int) error {
	_, err := exec.Exec(`
		DELETE FROM publish_history
		WHERE id IN (
			SELECT id FROM (
				SELECT id, ROW_NUMBER() OVER (
					PARTITION BY profile_id ORDER BY sent_at DESC, id DESC
				) AS position
				FROM publish_history
			) WHERE position > ?
		)`, limit)
	return err
}

func pruneProfileHistory(tx *sql.Tx, profileID string, limit int) error {
	_, err := tx.Exec(`
		DELETE FROM publish_history
		WHERE profile_id = ? AND id IN (
			SELECT id FROM (
				SELECT id, ROW_NUMBER() OVER (
					ORDER BY sent_at DESC, id DESC
				) AS position
				FROM publish_history WHERE profile_id = ?
			) WHERE position > ?
		)`, profileID, profileID, limit)
	return err
}
