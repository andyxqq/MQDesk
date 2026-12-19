package storage

import (
	"strings"
	"testing"
)

func TestProfileVariables(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	settings := Settings{ID: "a", Host: "broker", Variables: map[string]string{"sn": "old"}}
	if err := s.SaveProfile(settings, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveSubscriptions("a", []Subscription{{Topic: "${sn}/#"}}); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveVariables("a", map[string]string{"sn": "new"}); err != nil {
		t.Fatal(err)
	}
	settings.Variables = nil
	if err := s.SaveProfile(settings, ""); err != nil {
		t.Fatal(err)
	}
	profiles, err := s.Profiles()
	if err != nil {
		t.Fatal(err)
	}
	p := profiles[0]
	if p.Host != "broker" || p.Variables["sn"] != "new" || p.Subscriptions[0].Topic != "${sn}/#" {
		t.Fatal("profile did not round trip")
	}
	p.ID = "clone"
	if err := s.SaveProfile(p.Settings, p.Password); err != nil {
		t.Fatal(err)
	}
	p.ID = "import"
	if err := s.ImportProfiles([]Profile{p}); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveVariables("a", nil); err != nil {
		t.Fatal(err)
	}
	profiles, err = s.Profiles()
	if err != nil {
		t.Fatal(err)
	}
	if len(profiles) != 3 || len(profiles[0].Variables) != 0 || profiles[1].Variables["sn"] != "new" || profiles[2].Variables["sn"] != "new" {
		t.Fatal("clone/import lost variables")
	}
	if s.SaveVariables("unknown", nil) == nil {
		t.Fatal("accepted unknown profile")
	}
	for _, vars := range []map[string]string{{"1sn": "x"}, {"sn": ""}, {"sn": " "}, {"sn": "${other}"}, {"sn": "x\x00"}, {"sn": "\xff"}} {
		if s.SaveVariables("a", vars) == nil || s.SaveProfile(Settings{ID: "a", Variables: vars}, "") == nil || s.ImportProfiles([]Profile{{Settings: Settings{ID: "bad", Variables: vars}}}) == nil {
			t.Fatalf("accepted %q", vars)
		}
	}
}

func TestResolveTopic(t *testing.T) {
	vars := map[string]string{"_sn2": "设备", "wild": "+", "dollar": "$", "limit": strings.Repeat("中", 21845)}
	for _, topic := range []string{"", "${}", "${bad-name}", "${1}", "${missing}", "${_sn2", "${${_sn2}}", "${wild}", "#", "\x00", "\xff", "${limit}a", "${dollar}{_sn2}"} {
		if _, err := resolveTopic(topic, vars); err == nil {
			t.Fatalf("accepted %q", topic)
		}
	}
	for template, want := range map[string]string{"$SYS/${_sn2}/${_sn2}": "$SYS/设备/设备", "${limit}": vars["limit"]} {
		if got, err := resolveTopic(template, vars); err != nil || got != want {
			t.Fatalf("%s: length %d, %v", template, len(got), err)
		}
	}
}
