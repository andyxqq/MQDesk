package storage

import (
	"encoding/json"
	"fmt"
)

func (s *Store) ImportProfiles(profiles []Profile) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, profile := range profiles {
		if profile.ID == "" {
			return fmt.Errorf("导入的连接缺少 ID")
		}
		if err := validateVariables(profile.Variables); err != nil {
			return fmt.Errorf("无法导入连接 %q: %w", profile.Name, err)
		}
		if err := validateQuickCommands(profile.QuickCommands); err != nil {
			return fmt.Errorf("无法导入连接 %q: %w", profile.Name, err)
		}
		settings, err := json.Marshal(profile.Settings)
		if err != nil {
			return err
		}
		if profile.Subscriptions == nil {
			profile.Subscriptions = []Subscription{}
		}
		subscriptions, err := json.Marshal(profile.Subscriptions)
		if err != nil {
			return err
		}
		password, err := s.protectPassword([]byte(profile.Password), true)
		if err != nil {
			return fmt.Errorf("无法保存连接 %q 的密码: %w", profile.Name, err)
		}
		_, err = tx.Exec(`INSERT INTO profiles (id, settings, password, subscriptions) VALUES (?, ?, ?, ?)`,
			profile.ID, string(settings), password, string(subscriptions))
		if err != nil {
			return fmt.Errorf("无法导入连接 %q: %w", profile.Name, err)
		}
	}
	return tx.Commit()
}
