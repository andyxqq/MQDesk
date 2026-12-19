package storage

import (
	"database/sql"
	"encoding/json"
	"errors"
)

// Broker acknowledgements are separate from locally edited subscriptions.
func (s *Store) LoadApplied(profile, endpoint string) (map[string]byte, error) {
	filters := make(map[string]byte)
	var data string
	err := s.db.QueryRow(`SELECT filters FROM broker_sessions WHERE profile_id=? AND endpoint=?`, profile, endpoint).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return filters, nil
	}
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal([]byte(data), &filters)
	return filters, err
}

func (s *Store) SaveApplied(profile, endpoint string, filters map[string]byte) error {
	if len(filters) == 0 {
		_, err := s.db.Exec(`DELETE FROM broker_sessions WHERE profile_id=? AND endpoint=?`, profile, endpoint)
		return err
	}
	data, err := json.Marshal(filters)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT OR REPLACE INTO broker_sessions(profile_id,endpoint,filters) SELECT id,?,? FROM profiles WHERE id=?`, endpoint, string(data), profile)
	return err
}
