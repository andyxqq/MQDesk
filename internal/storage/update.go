package storage

import (
	"context"
	"os"
	"path/filepath"
)

func (s *Store) DatabasePath() (string, error) {
	return filepath.Abs(filepath.Join(s.dir, "mqdesk.sqlite3"))
}

// BackupBeforeUpdate snapshots SQLite including committed WAL changes. Keep
// the previous snapshot until its replacement is complete.
func (s *Store) BackupBeforeUpdate(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.messageMu.RLock()
	err := s.flushMessages()
	s.messageMu.RUnlock()
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(s.dir, "mqdesk-backup-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = f.Close(); err != nil {
		return err
	}
	if _, err = s.db.ExecContext(ctx, "VACUUM INTO ?", filepath.ToSlash(f.Name())); err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(s.dir, "mqdesk.sqlite3.pre-update"))
}
