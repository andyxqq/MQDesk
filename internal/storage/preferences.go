package storage

import (
	"database/sql"
	"errors"
	"fmt"
)

const (
	DefaultHistoryLimit = 500
	MinHistoryLimit     = 1
	MaxHistoryLimit     = 100000
)

type Preferences struct {
	Theme        string `json:"theme"`
	CloseToTray  bool   `json:"closeToTray"`
	HistoryLimit int    `json:"historyLimit"`
	Language     string `json:"language"`
}

func (s *Store) GetPreferences() (Preferences, error) {
	var preferences Preferences
	err := s.db.QueryRow(`SELECT theme, close_to_tray, history_limit, language FROM preferences WHERE id = 1`).
		Scan(&preferences.Theme, &preferences.CloseToTray, &preferences.HistoryLimit, &preferences.Language)
	if errors.Is(err, sql.ErrNoRows) {
		return Preferences{Theme: "light", HistoryLimit: DefaultHistoryLimit, Language: "zh-CN"}, nil
	}
	if err != nil {
		return Preferences{}, err
	}
	if preferences.HistoryLimit < MinHistoryLimit || preferences.HistoryLimit > MaxHistoryLimit {
		preferences.HistoryLimit = DefaultHistoryLimit
	}
	if preferences.Language != "en-US" {
		preferences.Language = "zh-CN"
	}
	return preferences, nil
}

func (s *Store) SavePreferences(preferences Preferences) error {
	switch preferences.Theme {
	case "light", "dark", "system":
	default:
		return fmt.Errorf("无效的主题 %q", preferences.Theme)
	}
	if preferences.HistoryLimit < MinHistoryLimit || preferences.HistoryLimit > MaxHistoryLimit {
		return fmt.Errorf("发送历史最大条数必须在 %d 到 %d 之间", MinHistoryLimit, MaxHistoryLimit)
	}
	if preferences.Language != "zh-CN" && preferences.Language != "en-US" {
		return fmt.Errorf("无效的语言 %q", preferences.Language)
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`INSERT INTO preferences (id, theme, close_to_tray, history_limit, language) VALUES (1, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET theme = excluded.theme, close_to_tray = excluded.close_to_tray,
		history_limit = excluded.history_limit, language = excluded.language`,
		preferences.Theme, preferences.CloseToTray, preferences.HistoryLimit, preferences.Language); err != nil {
		return err
	}
	if err := pruneHistoryAll(tx, preferences.HistoryLimit); err != nil {
		return err
	}
	return tx.Commit()
}
