package storage

import (
	"fmt"
	"strings"
	"time"

	"mqdesk/internal/payload"
)

const (
	MinScheduledIntervalMs = 100
	MaxScheduledIntervalMs = 24 * 60 * 60 * 1000
)

type ScheduledPublish struct {
	ID              string `json:"id"`
	ProfileID       string `json:"profileId"`
	Name            string `json:"name"`
	Topic           string `json:"topic"`
	Payload         string `json:"payload"`
	PayloadTemplate bool   `json:"payloadTemplate"`
	Format          string `json:"format"`
	QoS             byte   `json:"qos"`
	Retain          bool   `json:"retain"`
	IntervalMs      int64  `json:"intervalMs"`
	Enabled         bool   `json:"enabled"`
	CreatedAt       int64  `json:"createdAt"`
	UpdatedAt       int64  `json:"updatedAt"`
}

func (t *ScheduledPublish) normalize() error {
	t.ID = strings.TrimSpace(t.ID)
	t.ProfileID = strings.TrimSpace(t.ProfileID)
	if t.ID == "" {
		return fmt.Errorf("定时任务 ID 不能为空")
	}
	if t.ProfileID == "" {
		return fmt.Errorf("定时任务所属连接不能为空")
	}
	t.Topic = strings.TrimSpace(t.Topic)
	if t.Topic == "" || strings.ContainsAny(t.Topic, "+#\x00") {
		return fmt.Errorf("定时任务主题不能为空或包含通配符")
	}
	if t.PayloadTemplate && (t.Format == "Text" || t.Format == "JSON") {
		if err := payload.ValidateTemplateSyntax(t.Format, t.Payload); err != nil {
			return fmt.Errorf("定时任务动态变量无效: %w", err)
		}
	} else if _, err := payload.Decode(t.Format, t.Payload); err != nil {
		return fmt.Errorf("定时任务消息无效: %w", err)
	}
	if t.QoS > 2 {
		return fmt.Errorf("定时任务 QoS 必须在 0 到 2 之间")
	}
	if t.IntervalMs < MinScheduledIntervalMs || t.IntervalMs > MaxScheduledIntervalMs {
		return fmt.Errorf("定时任务间隔必须在 100ms 到 24h 之间")
	}
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" {
		t.Name = t.Topic
	}
	now := time.Now().UnixMilli()
	if t.CreatedAt <= 0 {
		t.CreatedAt = now
	}
	if t.UpdatedAt <= 0 {
		t.UpdatedAt = now
	}
	return nil
}

func (s *Store) ScheduledPublishes(profileID string) ([]ScheduledPublish, error) {
	query := `
		SELECT id, profile_id, name, topic, payload, payload_template, format, qos, retain,
			interval_ms, enabled, created_at, updated_at
		FROM scheduled_publishes`
	args := []any{}
	if profileID != "" {
		query += ` WHERE profile_id = ?`
		args = append(args, profileID)
	}
	query += ` ORDER BY created_at ASC, rowid ASC`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tasks := []ScheduledPublish{}
	for rows.Next() {
		var task ScheduledPublish
		if err := rows.Scan(
			&task.ID,
			&task.ProfileID,
			&task.Name,
			&task.Topic,
			&task.Payload,
			&task.PayloadTemplate,
			&task.Format,
			&task.QoS,
			&task.Retain,
			&task.IntervalMs,
			&task.Enabled,
			&task.CreatedAt,
			&task.UpdatedAt,
		); err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}
	return tasks, rows.Err()
}

func (s *Store) SaveScheduledPublish(task ScheduledPublish) error {
	if err := task.normalize(); err != nil {
		return err
	}
	_, err := s.db.Exec(`
		INSERT INTO scheduled_publishes
			(id, profile_id, name, topic, payload, payload_template, format, qos, retain,
			 interval_ms, enabled, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET
			profile_id = excluded.profile_id,
			name = excluded.name,
			topic = excluded.topic,
			payload = excluded.payload,
			payload_template = excluded.payload_template,
			format = excluded.format,
			qos = excluded.qos,
			retain = excluded.retain,
			interval_ms = excluded.interval_ms,
			enabled = excluded.enabled,
			updated_at = excluded.updated_at`,
		task.ID,
		task.ProfileID,
		task.Name,
		task.Topic,
		task.Payload,
		task.PayloadTemplate,
		task.Format,
		task.QoS,
		task.Retain,
		task.IntervalMs,
		task.Enabled,
		task.CreatedAt,
		task.UpdatedAt,
	)
	return err
}

func (s *Store) DeleteScheduledPublish(id string) error {
	_, err := s.db.Exec(`DELETE FROM scheduled_publishes WHERE id = ?`, id)
	return err
}

func (s *Store) DeleteScheduledPublishesByProfile(profileID string) error {
	_, err := s.db.Exec(`DELETE FROM scheduled_publishes WHERE profile_id = ?`, profileID)
	return err
}
