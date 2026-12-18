package storage

import "testing"

func TestMoveProfiles(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	sub := Subscription{Topic: "sensor/+", Enabled: true, QoS: 1}
	if err := store.ImportProfiles([]Profile{
		{Settings: Settings{ID: "a", Group: "A/B", Client: "client-a"}, Subscriptions: []Subscription{sub}},
		{Settings: Settings{ID: "b", Group: "A"}},
		{Settings: Settings{ID: "c", Group: "AB"}},
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.MoveProfiles(map[string]string{"a": "新组/B", "b": ""}); err != nil {
		t.Fatal(err)
	}
	profiles, err := store.Profiles()
	if err != nil {
		t.Fatal(err)
	}
	if len(profiles) != 3 {
		t.Fatalf("got %d profiles", len(profiles))
	}
	want := map[string]string{"a": "新组/B", "b": "", "c": "AB"}
	for _, p := range profiles {
		if p.Group != want[p.ID] {
			t.Errorf("%s group = %q", p.ID, p.Group)
		}
		if p.ID == "a" && (p.Client != "client-a" || len(p.Subscriptions) != 1 || p.Subscriptions[0] != sub) {
			t.Error("client or subscriptions changed")
		}
	}
}
