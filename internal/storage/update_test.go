package storage

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestBackupBeforeUpdate(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err = s.db.Exec("CREATE TABLE snapshot (value INTEGER)"); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err = s.db.Exec("INSERT INTO snapshot VALUES (1)"); err != nil {
			t.Fatal(err)
		}
		if err = s.BackupBeforeUpdate(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	db, err := sql.Open("sqlite", filepath.ToSlash(filepath.Join(dir, "mqdesk.sqlite3.pre-update")))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var n int
	if err = db.QueryRow("SELECT count(*) FROM snapshot").Scan(&n); err != nil || n != 2 {
		t.Fatal(err, n)
	}
}
