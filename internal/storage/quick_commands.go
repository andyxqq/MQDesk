package storage

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"mqdesk/internal/payload"
)

type QuickCommand struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Topic           string `json:"topic"`
	LiteralTopic    bool   `json:"literalTopic,omitempty"`
	Payload         string `json:"payload"`
	PayloadTemplate bool   `json:"payloadTemplate,omitempty"`
	Format          string `json:"format"`
	QoS             byte   `json:"qos"`
	Retain          bool   `json:"retain"`
	Color           string `json:"color"`
}

func validateQuickCommands(commands []QuickCommand) error {
	seen := make(map[string]bool, len(commands))
	for _, c := range commands {
		if strings.TrimSpace(c.ID) == "" || seen[c.ID] {
			return fmt.Errorf("快捷命令 ID 为空或重复: %q", c.ID)
		}
		seen[c.ID] = true
		if strings.TrimSpace(c.Name) == "" {
			return fmt.Errorf("快捷命令名称不能为空")
		}
		if strings.TrimSpace(c.Topic) == "" || strings.ContainsAny(c.Topic, "+#\x00") || !utf8.ValidString(c.Topic) || len(c.Topic) > 65535 {
			return fmt.Errorf("快捷命令 %q 的主题无效", c.Name)
		}
		if c.QoS > 2 {
			return fmt.Errorf("快捷命令 %q 的 QoS 无效", c.Name)
		}
		switch c.Format {
		case "JSON":
			if c.PayloadTemplate {
				if err := payload.ValidateTemplateSyntax(c.Format, c.Payload); err != nil {
					return fmt.Errorf("快捷命令 %q 的动态变量无效: %w", c.Name, err)
				}
			} else if c.Payload != "" && !json.Valid([]byte(c.Payload)) {
				return fmt.Errorf("快捷命令 %q 的 JSON 无效", c.Name)
			}
		case "Hex", "Base64":
			if _, err := payload.Decode(c.Format, c.Payload); err != nil {
				return fmt.Errorf("快捷命令 %q 的消息无效: %w", c.Name, err)
			}
		case "Text":
			if c.PayloadTemplate {
				if err := payload.ValidateTemplateSyntax(c.Format, c.Payload); err != nil {
					return fmt.Errorf("快捷命令 %q 的动态变量无效: %w", c.Name, err)
				}
			}
		default:
			return fmt.Errorf("快捷命令 %q 的格式无效", c.Name)
		}
		switch c.Color {
		case "default", "blue", "green", "orange", "red", "purple", "gray":
		default:
			return fmt.Errorf("快捷命令 %q 的颜色无效", c.Name)
		}
	}
	return nil
}

func (s *Store) SaveQuickCommands(id string, commands []QuickCommand) error {
	if commands == nil {
		commands = []QuickCommand{}
	}
	if err := validateQuickCommands(commands); err != nil {
		return err
	}
	data, err := json.Marshal(commands)
	if err != nil {
		return err
	}
	result, err := s.db.Exec(`UPDATE profiles SET settings = json_set(settings, '$.quickCommands', json(?)) WHERE id = ?`, string(data), id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return fmt.Errorf("无法保存快捷命令，连接配置 %q 不存在或不可写", id)
	}
	return nil
}
