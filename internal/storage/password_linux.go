package storage

func (s *Store) initPasswordKey(dir string) error {
	return s.loadPasswordKey(dir, nil)
}
