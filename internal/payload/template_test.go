package payload

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestRenderTemplateBuiltinsAndConsistency(t *testing.T) {
	now := time.Date(2026, 12, 24, 15, 20, 30, 123_000_000, time.UTC)
	counter := NewTemplateCounter()
	key := "p1\x00composer"
	tpl := `{
  "deviceId": "${deviceId}",
  "clientId": "${$clientId}",
  "req1": "${$uuid}",
  "req2": "${$uuid}",
  "ts": ${$timestamp},
  "tsMs": ${$timestampMs},
  "dt": "${$datetime}",
  "r1": ${$randomInt(20, 35)},
  "r2": ${$randomInt(-5, -5)},
  "seq1": ${$increment},
  "seq2": ${$increment},
  "escaped": "\${deviceId}"
}`
	vars := map[string]string{
		"deviceId": "dev\"01\nline\\end",
	}

	// Preview must not consume increment.
	preview, err := RenderTemplate(tpl, TemplateOptions{
		Format:        "JSON",
		Variables:     vars,
		ClientID:      "cid-1",
		Now:           now,
		Consume:       false,
		PeekIncrement: func() int64 { return counter.Peek(key) },
		NextIncrement: func() int64 { return counter.Next(key) },
	})
	if err != nil {
		t.Fatalf("preview failed: %v", err)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(preview), &parsed); err != nil {
		t.Fatalf("preview invalid JSON: %v\n%s", err, preview)
	}
	if parsed["deviceId"] != vars["deviceId"] {
		t.Fatalf("deviceId escaped wrong: %#v", parsed["deviceId"])
	}
	if parsed["clientId"] != "cid-1" || parsed["dt"] != "2026-12-24T15:20:30.123Z" {
		t.Fatalf("unexpected metadata: %#v", parsed)
	}
	if parsed["req1"] != parsed["req2"] {
		t.Fatalf("uuid should match within a single message: %v != %v", parsed["req1"], parsed["req2"])
	}
	if parsed["seq1"] != float64(1) || parsed["seq2"] != float64(1) {
		t.Fatalf("unexpected preview seq: %v %v", parsed["seq1"], parsed["seq2"])
	}
	if parsed["r2"] != float64(-5) {
		t.Fatalf("unexpected negative fixed randomInt: %v", parsed["r2"])
	}
	if parsed["escaped"] != "${deviceId}" {
		t.Fatalf("escaped placeholder wrong: %#v", parsed["escaped"])
	}

	// Real sends consume 1, 2, 3 and produce distinct UUIDs.
	var prevUUID string
	for expectedSeq := int64(1); expectedSeq <= 3; expectedSeq++ {
		out, err := RenderTemplate(tpl, TemplateOptions{
			Format:        "JSON",
			Variables:     vars,
			ClientID:      "cid-1",
			Now:           now,
			Consume:       true,
			PeekIncrement: func() int64 { return counter.Peek(key) },
			NextIncrement: func() int64 { return counter.Next(key) },
		})
		if err != nil {
			t.Fatalf("send %d failed: %v", expectedSeq, err)
		}
		var doc map[string]any
		if err := json.Unmarshal([]byte(out), &doc); err != nil {
			t.Fatalf("send %d invalid JSON: %v", expectedSeq, err)
		}
		if int64(doc["seq1"].(float64)) != expectedSeq {
			t.Fatalf("want seq %d got %v", expectedSeq, doc["seq1"])
		}
		r1 := int64(doc["r1"].(float64))
		if r1 < 20 || r1 > 35 {
			t.Fatalf("randomInt out of bounds: %d", r1)
		}
		uuidVal := doc["req1"].(string)
		if uuidVal == prevUUID {
			t.Fatalf("expected distinct UUID across messages")
		}
		prevUUID = uuidVal
	}
}

func TestRenderTemplateErrorsDoNotConsumeIncrement(t *testing.T) {
	counter := NewTemplateCounter()
	key := "p1\x00scheduled:t1"
	cases := []struct {
		name   string
		format string
		tpl    string
		vars   map[string]string
		want   string
	}{
		{"missing user var", "Text", "${$increment} ${missing}", map[string]string{}, "missing"},
		{"non-numeric outside json string", "JSON", `{"v": ${deviceId}}`, map[string]string{"deviceId": "a"}, "数值型"},
		{"partial number outside json string", "JSON", `{"v": 1${$increment}}`, map[string]string{}, "完整数值"},
		{"reversed randomInt", "Text", "${$randomInt(10,5)}", map[string]string{}, "下界"},
		{"bad randomInt args", "Text", "${$randomInt(a,b)}", map[string]string{}, "参数无效"},
		{"unknown builtin", "Text", "${$unknown}", map[string]string{}, "不支持"},
		{"unclosed", "Text", "${$timestamp", map[string]string{}, "右花括号"},
		{"invalid json result", "JSON", `{"a": ${$increment},}`, map[string]string{}, "JSON"},
		{"unsupported format", "Hex", "00 FF", map[string]string{}, "仅 Text 和 JSON"},
	}
	for _, tc := range cases {
		_, err := RenderTemplate(tc.tpl, TemplateOptions{
			Format:        tc.format,
			Variables:     tc.vars,
			Consume:       true,
			PeekIncrement: func() int64 { return counter.Peek(key) },
			NextIncrement: func() int64 { return counter.Next(key) },
		})
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s: want error containing %q, got %v", tc.name, tc.want, err)
		}
	}
	if counter.Peek(key) != 1 {
		t.Fatalf("failed renders consumed increment: next=%d", counter.Peek(key))
	}
	// Escaped backslash before placeholder still expands the placeholder.
	out, err := RenderTemplate(`\\${deviceId}`, TemplateOptions{
		Format:    "Text",
		Variables: map[string]string{"deviceId": "${notRecursive}"},
		Consume:   false,
	})
	if err != nil || out != `\\${notRecursive}` {
		t.Fatalf("unexpected non-recursive/escape output: %q %v", out, err)
	}
}

func TestValidateTemplateSyntax(t *testing.T) {
	if err := ValidateTemplateSyntax("JSON", `{"d":"${deviceId}","s":${$increment},"t":${$randomInt(1,3)}}`); err != nil {
		t.Fatalf("expected valid JSON template: %v", err)
	}
	if err := ValidateTemplateSyntax("JSON", `{"d":${deviceId}}`); err == nil {
		t.Fatal("expected error for non-numeric variable outside string")
	}
}
