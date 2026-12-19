package storage

import "testing"

func TestFavoritesPersistAndValidate(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := store.Favorites(); err != nil || len(got) != 0 {
		t.Fatalf("empty favorites = %+v, %v", got, err)
	}
	current := Favorite{
		ID: "current", ProfileID: "conn-1", Name: "  温度订阅  ",
		Topic: "factory/line01/telemetry", Payload: `{"temp":24}`, QoS: 1,
		Retain: true, Format: "JSON", CreatedAt: 1000,
	}
	global := Favorite{
		ID: "global", Topic: "factory/line01/command", Payload: "read",
		QoS: 2, Format: "Text", CreatedAt: 2000,
	}
	for _, favorite := range []Favorite{current, global} {
		if err := store.SaveFavorite(favorite); err != nil {
			t.Fatal(err)
		}
	}
	current.Name = "温度订阅"
	for _, invalid := range []Favorite{
		{ID: "bad-topic", Topic: "", Format: "JSON"},
		{ID: "bad-wildcard", Topic: "a/#", Format: "JSON"},
		{ID: "bad-qos", Topic: "a", QoS: 3, Format: "JSON"},
		{ID: "bad-format", Topic: "a", Format: "XML"},
		{ID: "", Topic: "a", Format: "JSON"},
	} {
		if err := store.SaveFavorite(invalid); err == nil {
			t.Errorf("accepted invalid favorite %+v", invalid)
		}
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	reopened, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	got, err := reopened.Favorites()
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].ID != "global" || got[1].ID != "current" {
		t.Fatalf("favorites order = %+v", got)
	}
	if got[1].Name != "温度订阅" || got[0].Name != global.Topic {
		t.Fatalf("normalized names = %q, %q", got[1].Name, got[0].Name)
	}
	if got[1] != current || got[0].ProfileID != "" || got[0].Retain {
		t.Fatalf("persisted favorites = %+v", got)
	}

	updated := global
	updated.ID = "global"
	updated.Name = "全局命令"
	updated.ProfileID = "conn-2"
	if err := reopened.SaveFavorite(updated); err != nil {
		t.Fatal(err)
	}
	if err := reopened.DeleteFavorite("current"); err != nil {
		t.Fatal(err)
	}
	if err := reopened.DeleteFavorite("missing"); err != nil {
		t.Fatal(err)
	}
	got, err = reopened.Favorites()
	if err != nil || len(got) != 1 || got[0].ProfileID != "conn-2" || got[0].Name != "全局命令" || got[0].CreatedAt != 2000 {
		t.Fatalf("updated favorites = %+v, %v", got, err)
	}
}

func TestDeleteProfileRemovesOnlyItsFavorites(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.SaveProfile(Settings{ID: "remove"}, ""); err != nil {
		t.Fatal(err)
	}
	for _, favorite := range []Favorite{
		{ID: "owned", ProfileID: "remove", Topic: "a", Format: "Text"},
		{ID: "other", ProfileID: "keep", Topic: "b", Format: "JSON"},
		{ID: "global", Topic: "c", Format: "Text"},
	} {
		if err := store.SaveFavorite(favorite); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.DeleteProfile("remove"); err != nil {
		t.Fatal(err)
	}
	got, err := store.Favorites()
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("favorites after profile delete = %+v", got)
	}
	for _, favorite := range got {
		if favorite.ID == "owned" {
			t.Fatal("deleted profile favorite remained")
		}
	}
}
