package storage

import (
	"fmt"
	"strings"
	"time"
)

type Favorite struct {
	ID              string `json:"id"`
	ProfileID       string `json:"profileId"`
	Name            string `json:"name"`
	Topic           string `json:"topic"`
	Payload         string `json:"payload"`
	PayloadTemplate bool   `json:"payloadTemplate"`
	QoS             byte   `json:"qos"`
	Retain          bool   `json:"retain"`
	Format          string `json:"format"`
	CreatedAt       int64  `json:"createdAt"`
}

func (f *Favorite) normalize() error {
	f.ID = strings.TrimSpace(f.ID)
	if f.ID == "" {
		return fmt.Errorf("收藏 ID 不能为空")
	}
	f.Name = strings.TrimSpace(f.Name)
	if f.Topic == "" || strings.ContainsAny(f.Topic, "+#\x00") {
		return fmt.Errorf("收藏主题不能为空或包含通配符")
	}
	if f.Name == "" {
		f.Name = f.Topic
	}
	if f.QoS > 2 {
		return fmt.Errorf("收藏 QoS 必须在 0 到 2 之间")
	}
	if !validPayloadFormat(f.Format) {
		return fmt.Errorf("收藏格式必须是 JSON、Text、Hex 或 Base64")
	}
	if f.CreatedAt <= 0 {
		f.CreatedAt = time.Now().UnixMilli()
	}
	return nil
}

func (s *Store) Favorites() ([]Favorite, error) {
	rows, err := s.db.Query(`
		SELECT id, profile_id, name, topic, payload, payload_template, qos, retain, format, created_at
		FROM favorites ORDER BY created_at DESC, rowid DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	favorites := []Favorite{}
	for rows.Next() {
		var favorite Favorite
		if err := rows.Scan(
			&favorite.ID,
			&favorite.ProfileID,
			&favorite.Name,
			&favorite.Topic,
			&favorite.Payload,
			&favorite.PayloadTemplate,
			&favorite.QoS,
			&favorite.Retain,
			&favorite.Format,
			&favorite.CreatedAt,
		); err != nil {
			return nil, err
		}
		favorites = append(favorites, favorite)
	}
	return favorites, rows.Err()
}

func (s *Store) SaveFavorite(favorite Favorite) error {
	if err := favorite.normalize(); err != nil {
		return err
	}
	_, err := s.db.Exec(`
		INSERT INTO favorites
			(id, profile_id, name, topic, payload, payload_template, qos, retain, format, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET
			profile_id = excluded.profile_id,
			name = excluded.name,
			topic = excluded.topic,
			payload = excluded.payload,
			payload_template = excluded.payload_template,
			qos = excluded.qos,
			retain = excluded.retain,
			format = excluded.format`,
		favorite.ID,
		favorite.ProfileID,
		favorite.Name,
		favorite.Topic,
		favorite.Payload,
		favorite.PayloadTemplate,
		favorite.QoS,
		favorite.Retain,
		favorite.Format,
		favorite.CreatedAt,
	)
	return err
}

func (s *Store) DeleteFavorite(id string) error {
	_, err := s.db.Exec(`DELETE FROM favorites WHERE id = ?`, id)
	return err
}
