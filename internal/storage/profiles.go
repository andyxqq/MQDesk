package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"path/filepath"

	_ "modernc.org/sqlite"
)

type Settings struct {
	ID            string `json:"id"`
	Group         string `json:"group"`
	Name          string `json:"name"`
	Host          string `json:"host"`
	Port          string `json:"port"`
	Protocol      string `json:"protocol"`
	Version       string `json:"version"`
	Client        string `json:"client"`
	Username      string `json:"username"`
	Timeout       string `json:"timeout"`
	KeepAlive     string `json:"keepAlive"`
	Clean         bool   `json:"clean"`
	AutoReconnect bool   `json:"autoReconnect"`
	Interval      string `json:"interval"`
}

type Subscription struct {
	Topic   string `json:"topic"`
	Color   string `json:"color"`
	QoS     byte   `json:"qos"`
	Enabled bool   `json:"enabled"`
}

type Profile struct {
	Settings
	Password      string         `json:"password"`
	Subscriptions []Subscription `json:"subscriptions"`
}

type Store struct{ db *sql.DB }

func Open(dir string) (*Store, error) {
	// Forward slashes and an absolute path keep Windows file paths portable in the driver.
	db, err := sql.Open("sqlite", filepath.ToSlash(filepath.Join(dir, "mqdesk.sqlite3")))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`
		PRAGMA busy_timeout = 5000;
		CREATE TABLE IF NOT EXISTS profiles (
			id TEXT PRIMARY KEY NOT NULL,
			settings TEXT NOT NULL,
			password BLOB,
			subscriptions TEXT NOT NULL DEFAULT '[]'
		);
		CREATE TABLE IF NOT EXISTS preferences (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			theme TEXT NOT NULL,
			close_to_tray BOOLEAN NOT NULL
		);
		CREATE TABLE IF NOT EXISTS favorites (
			id TEXT PRIMARY KEY NOT NULL,
			profile_id TEXT NOT NULL DEFAULT '',
			name TEXT NOT NULL,
			topic TEXT NOT NULL,
			payload TEXT NOT NULL,
			qos INTEGER NOT NULL CHECK (qos BETWEEN 0 AND 2),
			retain BOOLEAN NOT NULL,
			format TEXT NOT NULL CHECK (format IN ('JSON', 'Text')),
			created_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS favorites_profile
			ON favorites (profile_id, created_at DESC);`); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) Profiles() ([]Profile, error) {
	rows, err := s.db.Query(`SELECT settings, password, subscriptions FROM profiles ORDER BY rowid`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	profiles := []Profile{}
	for rows.Next() {
		var settings, subscriptions, password []byte
		if err := rows.Scan(&settings, &password, &subscriptions); err != nil {
			return nil, err
		}
		var profile Profile
		if err := json.Unmarshal(settings, &profile.Settings); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(subscriptions, &profile.Subscriptions); err != nil {
			return nil, err
		}
		decoded, err := protectPassword(password, false)
		if err != nil {
			return nil, fmt.Errorf("无法读取连接 %q 的密码: %w", profile.Name, err)
		}
		profile.Password = string(decoded)
		profiles = append(profiles, profile)
	}
	return profiles, rows.Err()
}

func (s *Store) MoveProfiles(groups map[string]string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for id, group := range groups {
		if _, err := tx.Exec(`UPDATE profiles SET settings = json_set(settings, '$.group', ?) WHERE id = ?`, group, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) SaveProfile(settings Settings, password string) error {
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	protected, err := protectPassword([]byte(password), true)
	if err != nil {
		return fmt.Errorf("无法保存连接密码: %w", err)
	}
	_, err = s.db.Exec(`INSERT INTO profiles (id, settings, password) VALUES (?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET settings = excluded.settings, password = excluded.password`, settings.ID, string(data), protected)
	return err
}

func (s *Store) DeleteProfile(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM favorites WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM profiles WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) SaveSubscriptions(id string, subscriptions []Subscription) error {
	if subscriptions == nil {
		subscriptions = []Subscription{}
	}
	data, err := json.Marshal(subscriptions)
	if err != nil {
		return err
	}
	result, err := s.db.Exec(`UPDATE profiles SET subscriptions = ? WHERE id = ?`, string(data), id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return fmt.Errorf("无法保存订阅，连接配置 %q 不存在或不可写", id)
	}
	return nil
}
