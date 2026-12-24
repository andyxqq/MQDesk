package storage

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

var variableName = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

func validateVariables(variables map[string]string) error {
	for name, value := range variables {
		if !variableName.MatchString(name) {
			return fmt.Errorf("无效的变量名 %q", name)
		}
		if strings.TrimSpace(value) == "" || strings.Contains(value, "${") || strings.ContainsRune(value, 0) || !utf8.ValidString(value) {
			return fmt.Errorf("变量 %q 必须是非空 UTF-8 文本且不能包含 NUL 或 ${", name)
		}
	}
	return nil
}

func (s *Store) SaveVariables(id string, variables map[string]string) error {
	if variables == nil {
		variables = map[string]string{}
	}
	if err := validateVariables(variables); err != nil {
		return err
	}
	data, err := json.Marshal(variables)
	if err != nil {
		return err
	}
	s.variablesMu.Lock()
	defer s.variablesMu.Unlock()
	result, err := s.db.Exec(`UPDATE profiles SET settings = json_set(settings, '$.variables', json(?)) WHERE id = ?`, string(data), id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return fmt.Errorf("无法保存变量，连接配置 %q 不存在或不可写", id)
	}
	return nil
}

// Hold the read lock through dispatch so a device switch cannot overtake a resolved send.
func (s *Store) WithScheduledTopic(id, template string, send func(string) error) error {
	return s.WithScheduledProfile(id, template, false, func(_ Settings, topic string) error {
		return send(topic)
	})
}

// WithScheduledProfile reads the latest profile settings (variables and clientId) under the variable read lock.
func (s *Store) WithScheduledProfile(id, template string, needPayloadVars bool, send func(Settings, string) error) error {
	var settings Settings
	if needPayloadVars || strings.Contains(template, "${") {
		s.variablesMu.RLock()
		defer s.variablesMu.RUnlock()
		var data []byte
		if err := s.db.QueryRow(`SELECT settings FROM profiles WHERE id = ?`, id).Scan(&data); err != nil {
			return fmt.Errorf("无法读取连接 %q 的变量: %w", id, err)
		}
		if err := json.Unmarshal(data, &settings); err != nil {
			return err
		}
		if err := validateVariables(settings.Variables); err != nil {
			return err
		}
	}
	topic, err := resolveTopic(template, settings.Variables)
	if err != nil {
		return err
	}
	return send(settings, topic)
}

func resolveTopic(template string, variables map[string]string) (string, error) {
	var topic strings.Builder
	for {
		prefix, rest, found := strings.Cut(template, "${")
		if topic.Len()+len(prefix) > 65535 {
			return "", fmt.Errorf("发布主题超过 65535 字节")
		}
		topic.WriteString(prefix)
		if !found {
			break
		}
		name, tail, closed := strings.Cut(rest, "}")
		if !closed || !variableName.MatchString(name) {
			return "", fmt.Errorf("主题变量格式错误: ${%s", rest)
		}
		value, ok := variables[name]
		if !ok {
			return "", fmt.Errorf("未定义主题变量 %q", name)
		}
		if topic.Len()+len(value) > 65535 {
			return "", fmt.Errorf("发布主题超过 65535 字节")
		}
		topic.WriteString(value)
		template = tail
	}
	result := topic.String()
	if strings.Contains(result, "${") {
		return "", fmt.Errorf("替换后的主题仍包含变量标记 ${")
	}
	if strings.TrimSpace(result) == "" || !utf8.ValidString(result) || strings.ContainsAny(result, "+#\x00") {
		return "", fmt.Errorf("发布主题必须是非空 UTF-8 文本且不能包含 +、# 或 NUL")
	}
	return result, nil
}
