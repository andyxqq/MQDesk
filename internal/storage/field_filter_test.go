package storage

import (
	"encoding/json"
	"mqdesk/internal/mqtt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestFieldFilter(t *testing.T) {
	data, err := os.ReadFile("../../testdata/b2.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Payload     string
		FieldFilter FieldFilter
		Match       bool
	}
	if err = json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		match, err := c.FieldFilter.compile()
		if err != nil || match(c.Payload) != c.Match {
			t.Errorf("%+v: %v", c, err)
		}
	}
	for _, f := range []FieldFilter{{Path: "$.a-b", Value: "1"}, {Path: "$[01]", Value: "1"}, {Path: "$[9007199254740992]", Value: "1"}, {Path: "$", Value: "bad"}, {Path: "$", Value: "1", FragmentIndex: -1}} {
		if _, err := f.compile(); err == nil {
			t.Errorf("accepted %+v", f)
		}
	}
}

func TestFieldFilterExactJSON(t *testing.T) {
	for _, tc := range []struct {
		body, want string
		match      bool
	}{
		{`{"a":[9007199254740993]}`, `{"a":[9007199254740992]}`, false},
		{`{"a":[1,1.0,1e0,-0,0.00120]}`, `{"a":[1.0,1e0,1,0,12e-4]}`, true},
		{`{"a":null}`, `{"b":null}`, false},
		{`1e400`, `10e399`, true},
		{`-1e+99999999999999999999`, `-0.1e100000000000000000000`, true},
		{`1e-99999999999999999999`, `0`, false},
		{`"1"`, `1`, false},
		{`  null `, `null`, true},
		{`true false`, `true`, false},
		{`"[1]"`, `[1]`, false},
	} {
		for _, tolerant := range []bool{false, true} {
			f := FieldFilter{Path: "$", Value: tc.want, Tolerant: tolerant}
			match, err := f.compile()
			if err != nil || match(tc.body) != tc.match {
				t.Errorf("%+v tolerant=%v: %v", tc, tolerant, err)
			}
		}
	}
}

func TestFieldFilterFallback(t *testing.T) {
	f := FieldFilter{Path: "$", Value: `[1e400]`, Tolerant: true}
	match, err := f.compile()
	if err != nil {
		t.Fatal(err)
	}
	for body, expected := range map[string]bool{
		"\xff[10e399]":                true,
		"[\u00a0[1e400]]":             false,
		"{\ufeff\"a\"\u2028:[1e400]}": false,
		"[\u0085[1e400]]":             true,
		`[[1e400]]`:                   false,
	} {
		if match(body) != expected {
			t.Errorf("%q want %v", body, expected)
		}
	}
}

func TestArchiveComparisonTracksTimeAndDeletedBaseline(t *testing.T) {
	s := archiveStore(t)
	now := time.Now().UnixMilli()
	format := byte(0)
	correlation := []byte{0xff}
	for _, m := range []mqtt.Message{
		{Topic: "A", Timestamp: now - 1, Text: "first"},
		{Topic: "A", Timestamp: now, Text: "tie", Properties: &mqtt.PublishProperties{
			PayloadFormat: &format, CorrelationData: &correlation, User: [][2]string{{"a", "1"}, {"a", "2"}},
		}},
		{Topic: "A", Timestamp: now, Text: "current"},
		{Topic: "A", Timestamp: now - 1, Text: "late write"},
	} {
		s.RecordMessage("a", m)
	}
	rows, err := s.Messages("a", MessageQuery{Limit: 4})
	if err != nil || len(rows) != 4 || rows[1].Text != "current" {
		t.Fatal(rows, err)
	}
	current := rows[1].ID
	rows, err = s.Messages("a", MessageQuery{PreviousTo: current, Limit: 1})
	if err != nil || len(rows) != 1 || rows[0].Text != "tie" {
		t.Fatal(rows, err)
	}
	baseline := MessageQuery{ExactID: rows[0].ID}
	rows, err = s.Messages("a", baseline)
	if err != nil || len(rows) != 1 || string(rows[0].Properties) != `{"payloadFormat":0,"correlationData":"/w==","user":[["a","1"],["a","2"]]}` {
		t.Fatal(rows, err)
	}
	rows, err = s.Messages("a", MessageQuery{PreviousTo: baseline.ExactID})
	if err != nil || len(rows) != 1 || rows[0].Text != "late write" {
		t.Fatal(rows, err)
	}
	if rows, err = s.Messages("b", baseline); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
	if err := s.ClearMessages("a"); err != nil {
		t.Fatal(err)
	}
	if rows, err = s.Messages("a", baseline); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
}

func TestArchiveFieldAndPrevious(t *testing.T) {
	s := archiveStore(t)
	now := time.Now().UnixMilli()
	for _, m := range []mqtt.Message{
		{Topic: "A", Text: `{"x":1}`},
		{Topic: "A", Binary: []byte("\xff{\"x\":1}")},
		{Topic: "A", Text: `{"x":2}`},
		{Topic: "A", Sent: true, Text: `{}`},
		{Topic: "a", Text: `{}`},
		{Topic: "A", Text: `{}`},
	} {
		m.Timestamp = now
		s.RecordMessage("a", m)
	}
	var q MessageQuery
	if err := json.Unmarshal([]byte(`{"exactTopic":"A","limit":1,"fieldFilter":{"path":"$.x","value":"1","fragmentIndex":0,"tolerant":true}}`), &q); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		rows, err := s.Messages("a", q)
		if err != nil || len(rows) != 1 || (rows[0].Binary != nil) != (i == 0) {
			t.Fatalf("page %d %+v %v", i, rows, err)
		}
		q.Before = rows[0].ID
	}
	if n, err := s.ExportMessages(t.Context(), "a", q, filepath.Join(t.TempDir(), "out.json"), false); err != nil || n != 2 {
		t.Fatalf("export %d %v", n, err)
	}
	rows, err := s.Messages("a", MessageQuery{Limit: 1})
	if err != nil || len(rows) != 1 {
		t.Fatal(rows, err)
	}
	q.PreviousTo = rows[0].ID
	rows, err = s.Messages("a", q)
	if err != nil || len(rows) != 1 || rows[0].Text != `{"x":2}` {
		t.Fatal(rows, err)
	}
	if rows, err = s.Messages("b", q); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
}
