package storage

import "testing"

func TestPreferencesPersist(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	if got, err := store.GetPreferences(); err != nil || got != (Preferences{Theme: "light", HistoryLimit: DefaultHistoryLimit, Language: "zh-CN"}) {
		t.Fatalf("default preferences = %+v, %v", got, err)
	}
	if err := store.SavePreferences(Preferences{Theme: "dark", CloseToTray: true, HistoryLimit: 200, Language: "zh-CN"}); err != nil {
		t.Fatal(err)
	}
	want := Preferences{Theme: "system", CloseToTray: true, HistoryLimit: 1000, Language: "en-US"}
	if err := store.SavePreferences(want); err != nil {
		t.Fatal(err)
	}
	if err := store.SavePreferences(Preferences{Theme: "invalid"}); err == nil {
		t.Fatal("accepted invalid theme")
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	reopened, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if got, err := reopened.GetPreferences(); err != nil || got != want {
		t.Fatalf("saved preferences = %+v, %v, want %+v", got, err, want)
	}
}

func TestDeleteProfile(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for _, id := range []string{"remove", "keep"} {
		if err := store.SaveProfile(Settings{ID: id}, ""); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.SaveSubscriptions("remove", []Subscription{{Topic: "removed/topic"}}); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := store.DeleteProfile("remove"); err != nil {
			t.Fatal(err)
		}
	}
	profiles, err := store.Profiles()
	if err != nil || len(profiles) != 1 || profiles[0].ID != "keep" {
		t.Fatalf("remaining profiles = %+v, %v", profiles, err)
	}
}
