package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

type Will struct {
	Topic   string `json:"topic"`
	Payload string `json:"payload"`
	Format  string `json:"format"`
	QoS     byte   `json:"qos"`
	Retain  bool   `json:"retain"`
}

type Settings struct {
	Path          string            `json:"path,omitempty"`
	CAPEM         string            `json:"caPem,omitempty"`
	Will          *Will             `json:"will,omitempty"`
	ID            string            `json:"id"`
	Group         string            `json:"group"`
	Name          string            `json:"name"`
	Host          string            `json:"host"`
	Port          string            `json:"port"`
	Protocol      string            `json:"protocol"`
	Version       string            `json:"version"`
	Client        string            `json:"client"`
	Username      string            `json:"username"`
	Timeout       string            `json:"timeout"`
	KeepAlive     string            `json:"keepAlive"`
	SessionExpiry uint32            `json:"sessionExpiry"`
	Clean         bool              `json:"clean"`
	AutoReconnect bool              `json:"autoReconnect"`
	Interval      string            `json:"interval"`
	Variables     map[string]string `json:"variables"`
	QuickCommands []QuickCommand    `json:"quickCommands"`
}

type Subscription struct {
	Topic   string `json:"topic"`
	Alias   string `json:"alias,omitempty"`
	Color   string `json:"color"`
	QoS     byte   `json:"qos"`
	Enabled bool   `json:"enabled"`
}

type Profile struct {
	Settings
	Password      string         `json:"password"`
	Subscriptions []Subscription `json:"subscriptions"`
}

type Store struct {
	dir           string
	passwordKey   []byte
	db            *sql.DB
	archiveReader *sql.DB
	variablesMu   sync.RWMutex
	startupLastID int64 // Snapshot for the current WebView, guarded by messageMu.
	messageMu     sync.RWMutex
	queue         chan pendingMessage
	health        archiveHealth
	writerDone    chan struct{}
	messageCounts map[string]int
	nextExpiry    time.Time
	policy        MessagePolicy
}

func Open(dir string) (*Store, error) {
	// Forward slashes and an absolute path keep Windows file paths portable in the driver.
	path := filepath.ToSlash(filepath.Join(dir, "mqdesk.sqlite3"))
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`
		PRAGMA busy_timeout = 5000;
		PRAGMA journal_mode = WAL;
		CREATE TABLE IF NOT EXISTS profiles (
			id TEXT PRIMARY KEY NOT NULL,
			settings TEXT NOT NULL,
			password BLOB,
			subscriptions TEXT NOT NULL DEFAULT '[]'
		);
		CREATE TABLE IF NOT EXISTS broker_sessions (
			profile_id TEXT NOT NULL, endpoint TEXT NOT NULL, filters TEXT NOT NULL,
			PRIMARY KEY(profile_id, endpoint)
		);
		CREATE TABLE IF NOT EXISTS preferences (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			theme TEXT NOT NULL,
			close_to_tray BOOLEAN NOT NULL,
			language TEXT NOT NULL DEFAULT 'zh-CN'
		);`); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensurePayloadTables(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureHistoryLimitColumn(db); err != nil {
		db.Close()
		return nil, err
	}
	if err := ensureLanguageColumn(db); err != nil {
		db.Close()
		return nil, err
	}
	s := &Store{db: db, dir: dir}
	if err := s.initPasswordKey(dir); err != nil {
		db.Close()
		return nil, err
	}
	// Searches may scan large payloads. Keep the single writer available for MQTT.
	reader, err := sql.Open("sqlite", path+"?_pragma=query_only(1)&_pragma=busy_timeout(5000)")
	if err != nil {
		db.Close()
		return nil, err
	}
	reader.SetMaxOpenConns(1)
	s.archiveReader = reader
	if err := s.openMessages(); err != nil {
		reader.Close()
		db.Close()
		return nil, err
	}
	return s, nil
}

func validPayloadFormat(format string) bool {
	return format == "JSON" || format == "Text" || format == "Hex" || format == "Base64"
}

const payloadTables = `
		CREATE TABLE IF NOT EXISTS publish_drafts (
			profile_id TEXT PRIMARY KEY NOT NULL,
			topic TEXT NOT NULL,
			payload TEXT NOT NULL,
			format TEXT NOT NULL CHECK (format IN ('JSON', 'Text', 'Hex', 'Base64')),
			qos INTEGER NOT NULL CHECK (qos BETWEEN 0 AND 2),
			retain BOOLEAN NOT NULL,
			updated_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS publish_history (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			profile_id TEXT NOT NULL,
			topic TEXT NOT NULL,
			payload TEXT NOT NULL,
			format TEXT NOT NULL CHECK (format IN ('JSON', 'Text', 'Hex', 'Base64')),
			qos INTEGER NOT NULL CHECK (qos BETWEEN 0 AND 2),
			retain BOOLEAN NOT NULL,
			sent_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS scheduled_publishes (
			id TEXT PRIMARY KEY NOT NULL,
			profile_id TEXT NOT NULL,
			name TEXT NOT NULL,
			topic TEXT NOT NULL,
			payload TEXT NOT NULL,
			format TEXT NOT NULL CHECK (format IN ('JSON', 'Text', 'Hex', 'Base64')),
			qos INTEGER NOT NULL CHECK (qos BETWEEN 0 AND 2),
			retain BOOLEAN NOT NULL,
			interval_ms INTEGER NOT NULL,
			enabled BOOLEAN NOT NULL,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS favorites (
			id TEXT PRIMARY KEY NOT NULL,
			profile_id TEXT NOT NULL DEFAULT '',
			name TEXT NOT NULL,
			topic TEXT NOT NULL,
			payload TEXT NOT NULL,
			qos INTEGER NOT NULL CHECK (qos BETWEEN 0 AND 2),
			retain BOOLEAN NOT NULL,
			format TEXT NOT NULL CHECK (format IN ('JSON', 'Text', 'Hex', 'Base64')),
			created_at INTEGER NOT NULL
		);`

const payloadIndexes = `
		CREATE INDEX IF NOT EXISTS publish_history_profile
			ON publish_history (profile_id, sent_at DESC, id DESC);
		CREATE INDEX IF NOT EXISTS scheduled_profile
			ON scheduled_publishes (profile_id, created_at ASC);
		CREATE INDEX IF NOT EXISTS favorites_profile
			ON favorites (profile_id, created_at DESC);`

func ensurePayloadTables(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// SQLite requires rebuilding tables to widen a CHECK constraint.
	var legacy []string
	var indexes []string
	for _, table := range []string{"publish_drafts", "publish_history", "scheduled_publishes", "favorites"} {
		var old bool
		err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM sqlite_schema
			WHERE type='table' AND name=? AND sql LIKE '%''JSON''%' AND sql NOT LIKE '%''Hex''%')`, table).Scan(&old)
		if err != nil {
			return err
		}
		if old {
			rows, err := tx.Query(`SELECT sql FROM sqlite_schema WHERE type='index' AND tbl_name=? AND sql IS NOT NULL`, table)
			if err != nil {
				return err
			}
			for rows.Next() {
				var ddl string
				if err := rows.Scan(&ddl); err != nil {
					rows.Close()
					return err
				}
				indexes = append(indexes, ddl)
			}
			if err := rows.Err(); err != nil {
				return err
			}
			if _, err := tx.Exec(`ALTER TABLE ` + table + ` RENAME TO ` + table + `_old`); err != nil {
				return err
			}
			legacy = append(legacy, table)
		}
	}
	if _, err := tx.Exec(payloadTables); err != nil {
		return err
	}
	for _, table := range legacy {
		if _, err := tx.Exec(`INSERT INTO ` + table + ` SELECT * FROM ` + table + `_old`); err != nil {
			return err
		}
		if table == "publish_history" {
			if _, err := tx.Exec(`UPDATE sqlite_sequence SET seq = max(seq, coalesce(
				(SELECT seq FROM sqlite_sequence WHERE name='publish_history_old'), 0))
				WHERE name='publish_history'`); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`DROP TABLE ` + table + `_old`); err != nil {
			return err
		}
	}
	for _, ddl := range indexes {
		if _, err := tx.Exec(ddl); err != nil {
			return err
		}
	}
	var literalTopic bool
	if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM pragma_table_info('publish_drafts') WHERE name='literal_topic')`).Scan(&literalTopic); err != nil {
		return err
	}
	if !literalTopic {
		if _, err := tx.Exec(`ALTER TABLE publish_drafts ADD COLUMN literal_topic INTEGER NOT NULL DEFAULT 0`); err != nil {
			return err
		}
	}
	for _, table := range []string{"publish_drafts", "favorites", "scheduled_publishes"} {
		var hasTemplate bool
		if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM pragma_table_info('` + table + `') WHERE name='payload_template')`).Scan(&hasTemplate); err != nil {
			return err
		}
		if !hasTemplate {
			if _, err := tx.Exec(`ALTER TABLE ` + table + ` ADD COLUMN payload_template INTEGER NOT NULL DEFAULT 0`); err != nil {
				return err
			}
		}
	}
	if _, err := tx.Exec(payloadIndexes); err != nil {
		return err
	}
	return tx.Commit()
}

func ensureLanguageColumn(db *sql.DB) error {
	_, err := db.Exec(`ALTER TABLE preferences ADD COLUMN language TEXT NOT NULL DEFAULT 'zh-CN'`)
	if err != nil && !strings.Contains(err.Error(), "duplicate column name") {
		return err
	}
	return nil
}
func ensureHistoryLimitColumn(db *sql.DB) error {
	rows, err := db.Query(`PRAGMA table_info(preferences)`)
	if err != nil {
		return err
	}
	hasColumn := false
	for rows.Next() {
		var cid, notNull, pk int
		var name, columnType string
		var defaultValue sql.NullString
		if err := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &pk); err != nil {
			rows.Close()
			return err
		}
		if name == "history_limit" {
			hasColumn = true
		}
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if hasColumn {
		return nil
	}
	_, err = db.Exec(`ALTER TABLE preferences ADD COLUMN history_limit INTEGER NOT NULL DEFAULT 500`)
	return err
}

func (s *Store) Close() error {
	s.messageMu.Lock()
	defer s.messageMu.Unlock()
	var err error
	if s.queue != nil {
		err = s.flushMessages()
		close(s.queue)
		<-s.writerDone
		s.queue = nil
	}
	if closeErr := s.archiveReader.Close(); err == nil {
		err = closeErr
	}
	if closeErr := s.db.Close(); err == nil {
		err = closeErr
	}
	return err
}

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
		if profile.Variables == nil {
			profile.Variables = map[string]string{}
		}
		if profile.QuickCommands == nil {
			profile.QuickCommands = []QuickCommand{}
		}
		if err := json.Unmarshal(subscriptions, &profile.Subscriptions); err != nil {
			return nil, err
		}
		decoded, err := s.protectPassword(password, false)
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
	if err := validateVariables(settings.Variables); err != nil {
		return err
	}
	if err := validateQuickCommands(settings.QuickCommands); err != nil {
		return err
	}
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	protected, err := s.protectPassword([]byte(password), true)
	if err != nil {
		return fmt.Errorf("无法保存连接密码: %w", err)
	}
	s.variablesMu.Lock()
	defer s.variablesMu.Unlock()
	_, err = s.db.Exec(`INSERT INTO profiles (id, settings, password) VALUES (?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET settings = json_set(excluded.settings,
			'$.variables', json_extract(CASE WHEN ? THEN profiles.settings ELSE excluded.settings END, '$.variables'),
			'$.quickCommands', json_extract(CASE WHEN ? THEN profiles.settings ELSE excluded.settings END, '$.quickCommands')),
		password = excluded.password`, settings.ID, string(data), protected, settings.Variables == nil, settings.QuickCommands == nil)
	return err
}

func (s *Store) DeleteProfile(id string) error {
	s.variablesMu.Lock()
	defer s.variablesMu.Unlock()
	s.messageMu.Lock()
	defer s.messageMu.Unlock()
	if err := s.flushMessages(); err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM favorites WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM publish_drafts WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM publish_history WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM scheduled_publishes WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM live_message_clear WHERE profile_id = ?`, id); err != nil {
		return err
	}
	delete(s.messageCounts, id)
	if _, err := tx.Exec(`DELETE FROM messages WHERE profile_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM broker_sessions WHERE profile_id = ?`, id); err != nil {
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
