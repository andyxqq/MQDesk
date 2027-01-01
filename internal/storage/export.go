package storage

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
)

type exportRow struct {
	Timestamp string `json:"timestamp"`
	Direction string `json:"direction"`
	Topic     string `json:"topic"`
	QoS       byte   `json:"qos"`
	Retain    bool   `json:"retain"`
	Size      int    `json:"size"`
	Encoding  string `json:"encoding"`
	Payload   string `json:"payload"`
}

func csvCell(text string) string {
	// Prevent spreadsheet formulas, including after whitespace.
	trimmed := strings.TrimLeftFunc(text, func(r rune) bool { return unicode.IsSpace(r) || r == '\ufeff' })
	if len(text) > 0 && strings.ContainsAny(text[:1], "\t\r\n") || len(trimmed) > 0 && strings.ContainsAny(trimmed[:1], "=+@-") {
		text = "'" + text
	}
	return `"` + strings.ReplaceAll(text, `"`, `""`) + `"`
}

// ExportMessages writes bounded pages beside the destination so a failed export leaves it intact.
func (s *Store) ExportMessages(ctx context.Context, profile string, q MessageQuery, path string, csv bool) (int, error) {
	q.Live, q.export, q.Before, q.Limit = false, true, 0, 500
	file, err := os.CreateTemp(filepath.Dir(path), ".mqdesk-*")
	if err != nil {
		return 0, err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	w := bufio.NewWriter(file)
	if csv {
		w.WriteString("\ufefftimestamp,direction,topic,qos,retain,size,encoding,payload\r\n")
	} else {
		w.WriteString("[\n")
	}
	count := 0
	for {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		rows, err := s.MessagesContext(ctx, profile, q)
		if err != nil {
			return 0, err
		}
		if len(rows) == 0 {
			break
		}
		for _, m := range rows {
			if err := ctx.Err(); err != nil {
				return 0, err
			}
			row := exportRow{time.UnixMilli(m.Timestamp).UTC().Format("2006-01-02T15:04:05.000Z"), "rx", m.Topic, m.QoS, m.Retain, m.Size, "utf-8", m.Text}
			if m.Sent {
				row.Direction = "tx"
			}
			if m.Binary != nil {
				row.Encoding = "base64"
				row.Payload = base64.StdEncoding.EncodeToString(m.Binary)
			}
			if csv {
				_, err = fmt.Fprintf(w, "\"%s\",\"%s\",%s,\"%d\",\"%t\",\"%d\",\"%s\",%s\r\n", row.Timestamp, row.Direction, csvCell(row.Topic), row.QoS, row.Retain, row.Size, row.Encoding, csvCell(row.Payload))
			} else {
				if count > 0 {
					w.WriteString(",\n")
				}
				data, e := json.Marshal(row)
				if e != nil {
					return 0, e
				}
				_, err = w.Write(data)
			}
			if err != nil {
				return 0, err
			}
			count++
			q.Before = m.ID
		}
	}
	if count == 0 {
		return 0, nil
	}
	if !csv {
		w.WriteString("\n]")
	}
	if err = w.Flush(); err != nil {
		return 0, err
	}
	if err = file.Close(); err != nil {
		return 0, err
	}
	if err = ctx.Err(); err != nil {
		return 0, err
	}
	if err = os.Rename(file.Name(), path); err != nil {
		return 0, err
	}
	return count, nil
}
