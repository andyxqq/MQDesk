package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"

	"mqdesk/internal/mqtt"
)

type MessagePolicy struct {
	Enabled bool `json:"enabled"`
	Limit   int  `json:"limit"`
	Days    int  `json:"days"`
}

type MessageQuery struct {
	export         bool
	Startup        bool         `json:"startup"`
	Live           bool         `json:"live"`
	Topic          string       `json:"topic"`
	ExactTopic     string       `json:"exactTopic"`
	ExcludedTopics []string     `json:"excludedTopics"`
	FieldFilter    *FieldFilter `json:"fieldFilter,omitempty"`
	PreviousTo     int64        `json:"previousTo,omitempty"`
	ExactID        int64        `json:"exactId,omitempty"`
	Exclude        string       `json:"exclude"`
	MatchCase      bool         `json:"matchCase"`
	Regex          bool         `json:"regex"`
	From           int64        `json:"from"`
	To             int64        `json:"to"`
	Direction      string       `json:"direction"`
	Before         int64        `json:"before"`
	Limit          int          `json:"limit"`
}

type Message struct {
	Properties json.RawMessage `json:"properties,omitempty"`
	ID         int64           `json:"id"`
	Timestamp  int64           `json:"timestamp"`
	Sent       bool            `json:"sent"`
	Topic      string          `json:"topic"`
	QoS        byte            `json:"qos"`
	Retain     bool            `json:"retain"`
	Text       string          `json:"text"`
	Binary     []byte          `json:"binary,omitempty"`
	Size       int             `json:"size"`
}

type pendingMessage struct {
	profile   string
	timestamp int64
	msg       mqtt.Message
	flush     chan error
	canceled  <-chan struct{}
}

func (s *Store) openMessages() error {
	_, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS message_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), enabled BOOLEAN NOT NULL, max_rows INTEGER NOT NULL, days INTEGER NOT NULL);
 INSERT OR IGNORE INTO message_policy VALUES(1,1,10000,30);
 CREATE TABLE IF NOT EXISTS live_message_clear (profile_id TEXT PRIMARY KEY, last_id INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id TEXT NOT NULL, timestamp INTEGER NOT NULL,
 sent BOOLEAN NOT NULL, topic TEXT NOT NULL, qos INTEGER NOT NULL, retain BOOLEAN NOT NULL, payload BLOB NOT NULL, properties BLOB);
 CREATE INDEX IF NOT EXISTS messages_profile ON messages(profile_id,id);
 CREATE INDEX IF NOT EXISTS messages_time ON messages(timestamp);
 CREATE INDEX IF NOT EXISTS messages_compare ON messages(profile_id,topic,sent,timestamp,id);`)
	if err != nil {
		return err
	}
	var hasProperties bool
	if err := s.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM pragma_table_info('messages') WHERE name='properties')`).Scan(&hasProperties); err != nil {
		return err
	}
	if !hasProperties {
		if _, err := s.db.Exec(`ALTER TABLE messages ADD COLUMN properties BLOB`); err != nil {
			return err
		}
	}
	p := &s.policy
	if err = s.db.QueryRow(`SELECT enabled,max_rows,days FROM message_policy WHERE id=1`).Scan(&p.Enabled, &p.Limit, &p.Days); err != nil {
		return err
	}
	if err = expireMessages(s.db, *p); err != nil {
		return err
	}
	s.messageCounts = make(map[string]int)
	s.nextExpiry = time.Now().Add(time.Minute)
	s.queue = make(chan pendingMessage, 1024)
	s.writerDone = make(chan struct{})
	s.health.queue = s.queue
	s.health.Enabled = p.Enabled
	s.health.failures = make(map[string]int64)
	go s.writeMessages(s.queue)
	return nil
}

// BeginWorkspace runs once per page load, before the page can start MQTT.
// A WebView reload keeps the writer and its queued messages alive.
func (s *Store) BeginWorkspace() error {
	s.messageMu.Lock()
	defer s.messageMu.Unlock()
	flushErr := s.flushMessages()
	if err := s.db.QueryRow(`SELECT COALESCE(MAX(id),0) FROM messages`).Scan(&s.startupLastID); err != nil {
		return err
	}
	return flushErr
}

func (s *Store) GetMessagePolicy() (MessagePolicy, error) {
	s.messageMu.RLock()
	defer s.messageMu.RUnlock()
	return s.policy, nil
}

func (s *Store) SaveMessagePolicy(p MessagePolicy) error {
	if p.Limit < 1 || p.Limit > 100000 || p.Days < 0 || p.Days > 3650 {
		return errors.New("消息保留设置无效")
	}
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
	if _, err = tx.Exec(`UPDATE message_policy SET enabled=?,max_rows=?,days=? WHERE id=1`, p.Enabled, p.Limit, p.Days); err != nil {
		return err
	}
	if err = expireMessages(tx, p); err != nil {
		return err
	}
	if p.Limit < s.policy.Limit {
		if _, err = tx.Exec(`DELETE FROM messages WHERE id IN (SELECT id FROM (
 SELECT id,row_number() OVER(PARTITION BY profile_id ORDER BY id DESC) AS n FROM messages) WHERE n>?)`, p.Limit); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	clear(s.messageCounts)
	s.policy = p
	s.health.mu.Lock()
	s.health.Enabled = p.Enabled
	s.health.mu.Unlock()
	return nil
}

func expireMessages(db interface {
	Exec(string, ...any) (sql.Result, error)
}, p MessagePolicy) error {
	if p.Days == 0 {
		return nil
	}
	_, err := db.Exec(`DELETE FROM messages WHERE timestamp < ?`, time.Now().Add(-time.Duration(p.Days)*24*time.Hour).UnixMilli())
	return err
}

func (s *Store) RecordMessage(profileID string, msg mqtt.Message) {
	s.messageMu.RLock()
	defer s.messageMu.RUnlock()
	if s.queue != nil && s.policy.Enabled && profileID != "" {
		timestamp := msg.Timestamp
		if timestamp == 0 {
			timestamp = time.Now().UnixMilli()
		}
		s.queue <- pendingMessage{profile: profileID, timestamp: timestamp, msg: msg}
		s.health.observeQueue()
	}
}

// A marker in the same FIFO waits for every preceding commit, including a partial batch.
func (s *Store) flushMessages() error {
	return s.flushMessagesContext(context.Background())
}

func (s *Store) flushMessagesContext(ctx context.Context) error {
	if s.queue == nil {
		return sql.ErrConnDone
	}
	// Only a reader that receives the result can consume a pending write error.
	done := make(chan error)
	select {
	case <-ctx.Done():
		return ctx.Err()
	case s.queue <- pendingMessage{flush: done, canceled: ctx.Done()}:
		s.health.observeQueue()
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case err := <-done:
		return err
	}
}

func (s *Store) writeMessages(queue <-chan pendingMessage) {
	defer close(s.writerDone)
	var failure error
	for first := range queue {
		s.health.observeQueue()
		batch := make([]pendingMessage, 0, 256)
		item := first
		if item.flush == nil {
			timer := time.NewTimer(10 * time.Millisecond)
		collect:
			for {
				batch = append(batch, item)
				if len(batch) == cap(batch) {
					break
				}
				select {
				case item = <-queue:
					s.health.observeQueue()
					if item.flush != nil {
						break collect
					}
				case <-timer.C:
					break collect
				}
			}
			timer.Stop()
			if err := s.insertMessages(batch); err != nil {
				log.Printf("record MQTT messages: %v", err)
				failure = err
			}
		}
		if item.flush != nil {
			select {
			case item.flush <- failure:
				failure = nil
			case <-item.canceled:
			}
		}
	}
}

func (s *Store) insertMessages(batch []pendingMessage) error {
	now := time.Now()
	if s.policy.Days > 0 {
		cutoff := now.Add(-time.Duration(s.policy.Days) * 24 * time.Hour).UnixMilli()
		batch = slices.DeleteFunc(batch, func(entry pendingMessage) bool { return entry.timestamp < cutoff })
	}
	if len(batch) == 0 {
		return nil
	}
	err := s.commitMessages(batch, now)
	if err != nil {
		// A rollback can leave the tail unvisited. Check each distinct profile
		// once, outside the transaction. A read error cannot prove deletion.
		deleted := make(map[string]bool)
		batch = slices.DeleteFunc(batch, func(entry pendingMessage) bool {
			if entry.profile == "" {
				return true
			}
			if _, checked := deleted[entry.profile]; !checked {
				var exists int
				deleted[entry.profile] = s.db.QueryRow("SELECT 1 FROM profiles WHERE id=?", entry.profile).Scan(&exists) == sql.ErrNoRows
			}
			return deleted[entry.profile]
		})
	}
	s.health.recordBatch(batch, err)
	return err
}

func (s *Store) commitMessages(batch []pendingMessage, now time.Time) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmt, err := tx.Prepare(`INSERT INTO messages(profile_id,timestamp,sent,topic,qos,retain,payload,properties)
 SELECT id,?,?,?,?,?,?,? FROM profiles WHERE id=?`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	profiles := map[string]int{}
	for i, entry := range batch {
		m := entry.msg
		// SQLite preserves TEXT and BLOB storage classes in a BLOB affinity column.
		var payload any = m.Text
		if m.Binary != nil {
			payload = m.Binary
		}
		var properties []byte
		if m.Properties != nil {
			properties, err = json.Marshal(m.Properties)
			if err != nil {
				return err
			}
		}
		result, err := stmt.Exec(entry.timestamp, m.Sent, m.Topic, m.QoS, m.Retain, payload, properties, entry.profile)
		if err != nil {
			return err
		}
		n, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if n > 0 {
			profiles[entry.profile]++
		} else {
			// Late message for a deleted profile. Exclude it even if this transaction rolls back.
			batch[i].profile = ""
		}
	}
	// Only the FIFO writer updates counts. Policy changes and deletes drain it first.
	expire := s.policy.Days > 0 && !now.Before(s.nextExpiry)
	if expire {
		if err = expireMessages(tx, s.policy); err != nil {
			return err
		}
		clear(s.messageCounts)
	}
	for profile, added := range profiles {
		count, ok := s.messageCounts[profile]
		if ok {
			count += added
		} else if err = tx.QueryRow("SELECT count(*) FROM messages WHERE profile_id=?", profile).Scan(&count); err != nil {
			return err
		}
		if excess := count - s.policy.Limit; excess > 0 {
			if _, err = tx.Exec("DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE profile_id=? ORDER BY id LIMIT ?)", profile, excess); err != nil {
				return err
			}
			count = s.policy.Limit
		}
		profiles[profile] = count
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	if expire {
		s.nextExpiry = now.Add(time.Minute)
	}
	for profile, count := range profiles {
		s.messageCounts[profile] = count
	}
	return nil
}

func (s *Store) ClearMessages(profileID string) error {
	s.messageMu.Lock()
	defer s.messageMu.Unlock()
	if err := s.flushMessages(); err != nil {
		return err
	}
	delete(s.messageCounts, profileID)
	_, err := s.db.Exec(`DELETE FROM messages WHERE profile_id=?`, profileID)
	return err
}

func (s *Store) ClearLiveMessages(profileID string) error {
	s.messageMu.Lock()
	defer s.messageMu.Unlock()
	if err := s.flushMessages(); err != nil {
		return err
	}
	_, err := s.db.Exec(`INSERT OR REPLACE INTO live_message_clear(profile_id,last_id)
 SELECT ?,COALESCE(MAX(id),0) FROM messages WHERE profile_id=?`, profileID, profileID)
	return err
}

func (s *Store) Messages(profileID string, q MessageQuery) ([]Message, error) {
	return s.MessagesContext(context.Background(), profileID, q)
}

func (s *Store) MessagesContext(ctx context.Context, profileID string, q MessageQuery) ([]Message, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if q.PreviousTo < 0 || q.PreviousTo > 1<<53-1 || q.ExactID < 0 || q.ExactID > 1<<53-1 || (q.PreviousTo != 0 && q.ExactID != 0) {
		return nil, errors.New("归档消息 ID 无效")
	}
	if q.PreviousTo > 0 || q.ExactID > 0 {
		// Compare across search pages, independent of the visible filters.
		if q.export && q.Before != 0 {
			return []Message{}, nil
		}
		q = MessageQuery{PreviousTo: q.PreviousTo, ExactID: q.ExactID, Limit: 1}
	}
	if q.Limit < 1 || q.Limit > 501 || q.Before < 0 {
		return nil, errors.New("消息分页参数无效")
	}
	matchField, err := q.FieldFilter.compile()
	if err != nil {
		return nil, err
	}
	goFilter := matchField != nil || q.Regex || q.Exclude != "" || (q.Topic != "" && !q.MatchCase)
	var matchTopic, matchExclude func(topic, body string) bool
	if goFilter {
		if q.Regex {
			flags := ""
			if !q.MatchCase {
				flags = "(?i)"
			}
			var topicRe, excludeRe *regexp.Regexp
			var err error
			if q.Topic != "" {
				topicRe, err = regexp.Compile(flags + q.Topic)
				if err != nil {
					return nil, errors.New("搜索正则表达式无效")
				}
			}
			if q.Exclude != "" {
				excludeRe, err = regexp.Compile(flags + q.Exclude)
				if err != nil {
					return nil, errors.New("排除正则表达式无效")
				}
			}
			matchTopic = func(topic, body string) bool {
				return topicRe == nil || topicRe.MatchString(topic) || topicRe.MatchString(body)
			}
			matchExclude = func(_, body string) bool {
				return excludeRe != nil && excludeRe.MatchString(body)
			}
		} else {
			norm := func(s string) string {
				if q.MatchCase {
					return s
				}
				return strings.ToLower(s)
			}
			term := norm(q.Topic)
			omitted := norm(q.Exclude)
			matchTopic = func(topic, body string) bool {
				return term == "" || strings.Contains(norm(topic), term) || strings.Contains(norm(body), term)
			}
			matchExclude = func(_, body string) bool {
				return omitted != "" && strings.Contains(norm(body), omitted)
			}
		}
	}
	s.messageMu.RLock()
	days, lastID := s.policy.Days, s.startupLastID
	if q.Live && q.Startup {
		// BeginWorkspace already flushed this snapshot. Never hold up clear or
		// delete while waiting for the archive reader; the UI discards stale rows.
		s.messageMu.RUnlock()
	} else {
		defer s.messageMu.RUnlock()
		if err := s.flushMessagesContext(ctx); err != nil {
			return nil, err
		}
	}
	query := `SELECT id,timestamp,sent,topic,qos,retain,payload,properties FROM messages WHERE profile_id=?`
	args := []any{profileID}
	if q.Live {
		// Later commits arrive through the live event stream, even on first selection.
		if q.Startup {
			query += ` AND id<=?`
			args = append(args, lastID)
		}
		query += ` AND id>COALESCE((SELECT last_id FROM live_message_clear WHERE profile_id=?),0)`
		args = append(args, profileID)
	}
	if q.ExactID > 0 {
		query += ` AND id=?`
		args = append(args, q.ExactID)
	}
	if q.PreviousTo > 0 {
		query += ` AND (topic,sent)=(SELECT topic,sent FROM messages WHERE profile_id=? AND id=?)
 AND (timestamp,id)<(SELECT timestamp,id FROM messages WHERE profile_id=? AND id=?)`
		args = append(args, profileID, q.PreviousTo, profileID, q.PreviousTo)
	}
	if q.ExactTopic != "" {
		query += " AND topic=?"
		args = append(args, q.ExactTopic)
	}
	if n := len(q.ExcludedTopics); n > 0 {
		query += " AND topic NOT IN (?" + strings.Repeat(",?", n-1) + ")"
		for _, topic := range q.ExcludedTopics {
			args = append(args, topic)
		}
	}
	if q.From != 0 {
		query += ` AND timestamp>=?`
		args = append(args, q.From)
	}
	if q.To != 0 {
		query += ` AND timestamp<=?`
		args = append(args, q.To)
	}
	if q.Before != 0 {
		query += ` AND id<?`
		args = append(args, q.Before)
	}
	switch q.Direction {
	case "", "all":
	case "rx", "tx":
		query += ` AND sent=?`
		args = append(args, q.Direction == "tx")
	default:
		return nil, errors.New("消息方向无效")
	}
	if days > 0 {
		query += " AND timestamp>=?"
		args = append(args, time.Now().Add(-time.Duration(days)*24*time.Hour).UnixMilli())
	}
	if q.Topic != "" && !goFilter {
		query += ` AND (instr(topic,?)>0 OR instr(payload,CAST(? AS BLOB))>0)`
		args = append(args, q.Topic, q.Topic)
	}
	cancel := func() {}
	if goFilter {
		ctx, cancel = context.WithTimeout(ctx, 3*time.Second)
	}
	defer cancel()
	sqlQuery := query + ` ORDER BY id DESC`
	if q.PreviousTo > 0 {
		sqlQuery = query + ` ORDER BY timestamp DESC,id DESC`
	}
	if !goFilter {
		sqlQuery += ` LIMIT ?`
		args = append(args, q.Limit)
	}
	searchError := func(err error) error {
		if goFilter && errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return errors.New("搜索超时，请缩小时间范围或简化表达式")
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return err
	}
	rows, err := s.archiveReader.QueryContext(ctx, sqlQuery, args...)
	if err != nil {
		return nil, searchError(err)
	}
	defer rows.Close()
	remaining := 16 << 20 // Same byte budget as appendLiveMessages.
	result := []Message{}
	for rows.Next() {
		if ctx.Err() != nil {
			break
		}
		var m Message
		var payload any
		var properties []byte
		if err := rows.Scan(&m.ID, &m.Timestamp, &m.Sent, &m.Topic, &m.QoS, &m.Retain, &payload, &properties); err != nil {
			return nil, searchError(err)
		}
		m.Properties = properties
		switch v := payload.(type) {
		case string:
			m.Text = v
		case []byte:
			m.Binary = v
		}
		if goFilter {
			body := m.Text
			if m.Binary != nil {
				body = string(m.Binary)
			}
			if matchExclude(m.Topic, body) || !matchTopic(m.Topic, body) || (matchField != nil && !matchField(body)) {
				continue
			}
		}
		m.Size = len(m.Text) + len(m.Binary)
		cost := m.Size + len(m.Topic) + len(properties)
		if q.export && len(result) > 0 && cost > remaining {
			break
		}
		if q.Live && cost > remaining {
			if cost > 16<<20 {
				continue
			}
			break
		}
		remaining -= cost
		result = append(result, m)
		if goFilter && len(result) >= q.Limit {
			break
		}
	}
	if err := searchError(rows.Err()); err != nil {
		return nil, err
	}
	return result, nil
}
