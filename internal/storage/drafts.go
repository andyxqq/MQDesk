package storage

import (
	"fmt"
	"strings"
	"time"
)

type Draft struct {
	LiteralTopic    bool   `json:"literalTopic"`
	PayloadTemplate bool   `json:"payloadTemplate"`
	ProfileID       string `json:"profileId"`
	Topic           string `json:"topic"`
	Payload         string `json:"payload"`
	Format          string `json:"format"`
	QoS             byte   `json:"qos"`
	Retain          bool   `json:"retain"`
	UpdatedAt       int64  `json:"updatedAt"`
}

func (d *Draft) normalize() error {
	d.ProfileID = strings.TrimSpace(d.ProfileID)
	if d.ProfileID == "" {
		return fmt.Errorf("草稿所属连接不能为空")
	}
	if !validPayloadFormat(d.Format) {
		return fmt.Errorf("草稿格式必须是 JSON、Text、Hex 或 Base64")
	}
	if d.QoS > 2 {
		return fmt.Errorf("草稿 QoS 必须在 0 到 2 之间")
	}
	if d.UpdatedAt <= 0 {
		d.UpdatedAt = time.Now().UnixMilli()
	}
	return nil
}

func (s *Store) Drafts() ([]Draft, error) {
	rows, err := s.db.Query(`
		SELECT profile_id, topic, payload, format, qos, retain, updated_at, literal_topic, payload_template
		FROM publish_drafts ORDER BY profile_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	drafts := []Draft{}
	for rows.Next() {
		var draft Draft
		if err := rows.Scan(
			&draft.ProfileID,
			&draft.Topic,
			&draft.Payload,
			&draft.Format,
			&draft.QoS,
			&draft.Retain,
			&draft.UpdatedAt, &draft.LiteralTopic, &draft.PayloadTemplate,
		); err != nil {
			return nil, err
		}
		drafts = append(drafts, draft)
	}
	return drafts, rows.Err()
}

func (s *Store) SaveDraft(draft Draft) error {
	if err := draft.normalize(); err != nil {
		return err
	}
	_, err := s.db.Exec(`
		INSERT INTO publish_drafts
			(profile_id, topic, payload, format, qos, retain, updated_at, literal_topic, payload_template)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (profile_id) DO UPDATE SET
			topic = excluded.topic,
			literal_topic = excluded.literal_topic,
			payload_template = excluded.payload_template,
			payload = excluded.payload,
			format = excluded.format,
			qos = excluded.qos,
			retain = excluded.retain,
			updated_at = excluded.updated_at`,
		draft.ProfileID,
		draft.Topic,
		draft.Payload,
		draft.Format,
		draft.QoS,
		draft.Retain,
		draft.UpdatedAt, draft.LiteralTopic, draft.PayloadTemplate,
	)
	return err
}
