package storage

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestPayloadFormatMigration(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "mqdesk.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	legacy := strings.ReplaceAll(payloadTables, ", 'Hex', 'Base64'", "")
	_, err = db.Exec(legacy + payloadIndexes + `
		CREATE INDEX history_topic ON publish_history(topic);
		INSERT INTO publish_drafts VALUES ('p','topic','old','Text',1,1,10);
		INSERT INTO publish_history VALUES (3,'p','topic','old','Text',1,1,10);
		INSERT INTO publish_history VALUES (9,'p','topic','old','Text',1,1,10);
		DELETE FROM publish_history WHERE id=9;
		INSERT INTO scheduled_publishes VALUES ('s','p','name','topic','old','Text',1,1,500,1,10,11);
		INSERT INTO favorites VALUES ('f','p','name','topic','old',1,1,'Text',10);`)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var count int
	if err := s.db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE type='index' AND name IN
		('history_topic','publish_history_profile','scheduled_profile','favorites_profile')`).Scan(&count); err != nil || count != 4 {
		t.Fatalf("indexes = %d, err = %v", count, err)
	}
	for format, text := range map[string]string{"Hex": "00 ff", "Base64": "AP8="} {
		if err := s.SaveDraft(Draft{ProfileID: format, Format: format, Payload: text}); err != nil {
			t.Fatal(err)
		}
		entry, err := s.AddPublishHistory(HistoryEntry{ProfileID: format, Topic: "topic", Format: format, Payload: text})
		if err != nil || entry.ID <= 9 {
			t.Fatalf("history id = %d, err = %v", entry.ID, err)
		}
		if err := s.SaveFavorite(Favorite{ID: format, ProfileID: format, Topic: "topic", Format: format, Payload: text}); err != nil {
			t.Fatal(err)
		}
		if err := s.SaveScheduledPublish(ScheduledPublish{ID: format, ProfileID: format, Topic: "topic", Format: format, Payload: text, IntervalMs: 500}); err != nil {
			t.Fatal(err)
		}
		if err := validateQuickCommands([]QuickCommand{{ID: format, Name: format, Topic: "topic", Format: format, Payload: text, Color: "default"}}); err != nil {
			t.Fatal(err)
		}
	}
	for _, table := range []string{"publish_drafts", "publish_history", "scheduled_publishes", "favorites"} {
		err := s.db.QueryRow(`SELECT count(*) FROM ` + table + ` WHERE
			(profile_id='p' AND format='Text' AND payload='old' AND qos=1 AND retain=1) OR
			(format='Hex' AND payload='00 ff') OR (format='Base64' AND payload='AP8=')`).Scan(&count)
		if err != nil || count != 3 {
			t.Fatalf("%s matching records = %d, err = %v", table, count, err)
		}
	}
}

func TestInvalidBinaryCommands(t *testing.T) {
	for format, text := range map[string]string{"Hex": "f", "Base64": "!!!", "HEX": "00", "base64": "AA=="} {
		task := ScheduledPublish{ID: "s", ProfileID: "p", Topic: "topic", Format: format, Payload: text, IntervalMs: 500}
		if task.normalize() == nil {
			t.Errorf("scheduled publish accepted %s %q", format, text)
		}
		cmd := QuickCommand{ID: "c", Name: "cmd", Topic: "topic", Format: format, Payload: text, Color: "default"}
		if validateQuickCommands([]QuickCommand{cmd}) == nil {
			t.Errorf("quick command accepted %s %q", format, text)
		}
	}
}
