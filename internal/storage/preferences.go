package storage

import (
	"database/sql"
	"errors"
	"fmt"
)

type Preferences struct {
	Theme       string `json:"theme"`
	CloseToTray bool   `json:"closeToTray"`
}

func (s *Store) GetPreferences() (Preferences, error) {
	var preferences Preferences
	err := s.db.QueryRow(`SELECT theme, close_to_tray FROM preferences WHERE id = 1`).Scan(&preferences.Theme, &preferences.CloseToTray)
	if errors.Is(err, sql.ErrNoRows) {
		return Preferences{Theme: "light"}, nil
	}
	return preferences, err
}

func (s *Store) SavePreferences(preferences Preferences) error {
	switch preferences.Theme {
	case "light", "dark", "system":
	default:
		return fmt.Errorf("无效的主题 %q", preferences.Theme)
	}
	_, err := s.db.Exec(`INSERT INTO preferences (id, theme, close_to_tray) VALUES (1, ?, ?)
		ON CONFLICT (id) DO UPDATE SET theme = excluded.theme, close_to_tray = excluded.close_to_tray`, preferences.Theme, preferences.CloseToTray)
	return err
}
