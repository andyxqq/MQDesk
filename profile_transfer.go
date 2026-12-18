package main

import "mqdesk/internal/storage"

func (d Desktop) ImportProfiles(profiles []storage.Profile) error {
	return d.store.ImportProfiles(profiles)
}
