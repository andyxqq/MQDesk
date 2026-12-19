package storage

import "testing"

func TestTransportSettings(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	want := Settings{ID: "test", Protocol: "wss", Path: "/custom?x=1", CAPEM: "certificate", Will: &Will{Topic: "status", Format: "Hex", Payload: "00 FF 41", QoS: 2, Retain: true}}
	if err := s.SaveProfile(want, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveVariables(want.ID, map[string]string{"sn": "one"}); err != nil {
		t.Fatal(err)
	}
	profiles, err := s.Profiles()
	if err != nil || len(profiles) != 1 {
		t.Fatalf("profiles: %v %v", profiles, err)
	}
	got := profiles[0]
	if got.Protocol != want.Protocol || got.Path != want.Path || got.CAPEM != want.CAPEM || got.Will == nil || *got.Will != *want.Will {
		t.Fatalf("settings lost: %+v", got)
	}
	if err := s.SaveProfile(Settings{ID: want.ID, Protocol: "mqtt"}, ""); err != nil {
		t.Fatal(err)
	}
	profiles, err = s.Profiles()
	if err != nil || len(profiles) != 1 || profiles[0].Will != nil || profiles[0].CAPEM != "" || profiles[0].Path != "" {
		t.Fatalf("stale transport settings: %v %v", profiles, err)
	}
}
