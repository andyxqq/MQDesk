package payload

import (
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
)

// Decode returns the MQTT payload as a byte string. Only the editor representation is persisted.
func Decode(format, text string) (string, error) {
	switch format {
	case "JSON", "Text":
		return text, nil
	case "Hex":
		data, err := hex.DecodeString(strings.Join(strings.Fields(text), ""))
		if err != nil {
			return "", errors.New("HEX 需要成对的十六进制数字")
		}
		return string(data), nil
	case "Base64":
		data, err := base64.StdEncoding.Strict().DecodeString(strings.Join(strings.Fields(text), ""))
		if err != nil {
			return "", errors.New("Base64 格式无效，请检查字符和补位")
		}
		return string(data), nil
	default:
		return "", errors.New("不支持的消息格式")
	}
}
