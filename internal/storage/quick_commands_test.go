package storage

import (
	"slices"
	"testing"
)

func TestQuickCommands(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	commands := []QuickCommand{
		{ID: "z", Name: "Clear", Topic: "${sn}/state", Format: "JSON", QoS: 2, Retain: true, Color: "default"},
		{ID: "a", Name: "Start", Topic: " start/${sn} ", LiteralTopic: true, Format: "Text", Payload: " go ", QoS: 1, Color: "blue"},
		{ID: "b", Name: "Stop", Topic: "stop", Format: "JSON", Payload: `{"stop":true}`, Color: "red"},
	}
	must(s.SaveProfile(Settings{ID: "p"}, ""))
	must(s.SaveQuickCommands("p", commands))
	must(s.SaveProfile(Settings{ID: "p", Variables: map[string]string{"sn": "one"}}, ""))
	profiles, err := s.Profiles()
	must(err)
	p := profiles[0]
	if !slices.Equal(p.QuickCommands, commands) || p.Variables["sn"] != "one" {
		t.Fatalf("profile = %+v", p)
	}
	p.ID = "clone"
	must(s.SaveProfile(p.Settings, ""))
	p.ID = "import"
	must(s.ImportProfiles([]Profile{p}))
	must(s.SaveQuickCommands("p", nil))
	profiles, err = s.Profiles()
	must(err)
	if len(profiles) != 3 || profiles[0].QuickCommands == nil || len(profiles[0].QuickCommands) != 0 || profiles[0].Variables["sn"] != "one" || !slices.Equal(profiles[1].QuickCommands, commands) || !slices.Equal(profiles[2].QuickCommands, commands) {
		t.Fatalf("after clear = %+v", profiles)
	}
	must(s.SaveProfile(Settings{ID: "clone", QuickCommands: []QuickCommand{}}, ""))
	must(s.DeleteProfile("import"))
	if s.SaveQuickCommands("import", commands) == nil {
		t.Fatal("accepted deleted profile")
	}
	must(s.SaveProfile(Settings{ID: "import"}, ""))
	profiles, err = s.Profiles()
	must(err)
	for _, profile := range profiles {
		if profile.QuickCommands == nil || len(profile.QuickCommands) != 0 {
			t.Fatalf("expected empty array for %s", profile.ID)
		}
	}
}

func TestInvalidQuickCommands(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.SaveProfile(Settings{ID: "p"}, ""); err != nil {
		t.Fatal(err)
	}
	valid := QuickCommand{ID: "a", Name: "Start", Topic: "start", Format: "JSON", Color: "green"}
	for name, change := range map[string]func(*QuickCommand){
		"duplicate": func(c *QuickCommand) { c.ID = "a" },
		"id":        func(c *QuickCommand) { c.ID = " " },
		"name":      func(c *QuickCommand) { c.Name = " " },
		"topic":     func(c *QuickCommand) { c.Topic = "test/#" },
		"format":    func(c *QuickCommand) { c.Format = "xml" },
		"json":      func(c *QuickCommand) { c.Payload = "{" },
		"qos":       func(c *QuickCommand) { c.QoS = 3 },
		"color":     func(c *QuickCommand) { c.Color = "pink" },
	} {
		bad := valid
		bad.ID = "b"
		change(&bad)
		settings := Settings{ID: "bad", QuickCommands: []QuickCommand{valid, bad}}
		if s.SaveQuickCommands("p", settings.QuickCommands) == nil || s.SaveProfile(settings, "") == nil || s.ImportProfiles([]Profile{{Settings: settings}}) == nil {
			t.Fatalf("accepted invalid %s", name)
		}
	}
}
