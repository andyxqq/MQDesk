package main

import (
	"context"
	"embed"
	"encoding/base64"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"time"

	"github.com/egoist/mygo"
	"mqdesk/internal/mqtt"
	"mqdesk/internal/simulator"
	"mqdesk/internal/storage"
)

//go:embed frontend/dist/index.html
var assets embed.FS

type Desktop struct {
	mqtt  *mqtt.Service
	store *storage.Store
}

func (d Desktop) MoveProfiles(groups map[string]string) error {
	return d.store.MoveProfiles(groups)
}

func (d Desktop) Profiles() ([]storage.Profile, error) {
	return d.store.Profiles()
}

func (d Desktop) SaveProfile(settings storage.Settings, password string) error {
	return d.store.SaveProfile(settings, password)
}

func (d Desktop) DeleteProfile(id string) error {
	return d.store.DeleteProfile(id)
}

func (d Desktop) Favorites() ([]storage.Favorite, error) {
	return d.store.Favorites()
}

func (d Desktop) SaveFavorite(favorite storage.Favorite) error {
	return d.store.SaveFavorite(favorite)
}

func (d Desktop) DeleteFavorite(id string) error {
	return d.store.DeleteFavorite(id)
}

func (d Desktop) GetPreferences() (storage.Preferences, error) {
	return d.store.GetPreferences()
}

func (d Desktop) SavePreferences(preferences storage.Preferences) error {
	return d.store.SavePreferences(preferences)
}

func (Desktop) Quit() {
	mygo.App.Quit()
}

func (d Desktop) SaveSubscriptions(id string, subscriptions []storage.Subscription) error {
	return d.store.SaveSubscriptions(id, subscriptions)
}

func openStore() (*storage.Store, error) {
	dir := os.Getenv("MQDESK_DATA_DIR")
	if dir == "" {
		base := os.Getenv("LOCALAPPDATA")
		if base == "" {
			var err error
			base, err = os.UserConfigDir()
			if err != nil {
				return nil, err
			}
		}
		dir = filepath.Join(base, "MQDesk")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	return storage.Open(dir)
}

func (d Desktop) Connect(ctx context.Context, id string, cfg mqtt.Config, filters map[string]byte, channel *mygo.Channel[mqtt.Event]) error {
	return d.mqtt.Run(ctx, id, cfg, filters, channel.Send)
}

func (d Desktop) SetSubscriptions(id string, filters map[string]byte) error {
	return d.mqtt.SetSubscriptions(id, filters)
}

func (d Desktop) Publish(id, topic string, qos byte, retain bool, text string) (mqtt.Message, error) {
	return d.mqtt.Publish(id, topic, qos, retain, text)
}

func (Desktop) Stream(ctx context.Context, topic string, rate int, channel *mygo.Channel[[]simulator.Message]) error {
	return simulator.Stream(ctx, topic, rate, channel.Send)
}

func (Desktop) Ready() error {
	if file := os.Getenv("MQDESK_READY_FILE"); file != "" {
		return os.WriteFile(file, []byte(strconv.FormatInt(time.Now().UnixMilli(), 10)), 0600)
	}
	return nil
}

// trayIconPNG is a 32×32 PNG of the app's activity glyph.
const trayIconPNG = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAuUlEQVR42t1X2w2AIAyEhhF0BFlMxtLFdATZQb80hIDybJF+mQi53vUacowRF/f9mObjLAm0ryMPaqA08FcjgAnuwgBMcBcWUJsQsNnbKrShAGWJ2AvbMjzfUun/KwAp7G/mphr9K2CzJ9+CUmMASvbeNQxlJZV2nn27b5MoYkITMHYkIqTLHI9UX0PTjCle6e8xih0fUIBW3YLqz3GTCmSb0BcaMPJBO2uIqYKJBSH5rWY0Iw+n5HUBwMBOQn3P4VwAAAAASUVORK5CYII="

func enableCloseToTray(window *mygo.Window, store *storage.Store) {
	icon, err := base64.StdEncoding.DecodeString(trayIconPNG)
	if err != nil {
		log.Printf("decode tray icon: %v", err)
		return
	}
	var tray *mygo.Tray
	removeTray := func() {
		if tray != nil {
			tray.Destroy()
			tray = nil
		}
	}
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{Label: "打开 MQ Desk", Click: func(*mygo.MenuItem, *mygo.Window) {
			window.Show()
			removeTray()
		}},
		{Label: "退出", Click: func(*mygo.MenuItem, *mygo.Window) { mygo.App.Quit() }},
	})
	window.OnClosed(removeTray)
	window.OnClose(func(event *mygo.CloseEvent) {
		if event.Quitting {
			return
		}
		preferences, err := store.GetPreferences()
		if err != nil {
			log.Printf("read preferences on close: %v", err)
			return
		}
		if !preferences.CloseToTray {
			return
		}
		if tray == nil {
			tray, err = mygo.NewTray(mygo.TrayOptions{ID: "mqdesk", Icon: icon, ToolTip: "MQ Desk", Menu: menu})
			if err != nil {
				log.Printf("create tray: %v", err)
				return
			}
		}
		event.PreventDefault()
		window.Hide()
	})
}

func main() {
	web, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatal(err)
	}
	mygo.SetFrontend(web)
	mygo.App.SetName("MQDesk")
	store, err := openStore()
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()
	mygo.Bind(Desktop{mqtt: &mqtt.Service{}, store: store})
	mygo.App.WhenReady(func() {
		url := "/"
		switch rate := os.Getenv("MQDESK_BENCHMARK"); rate {
		case "100", "1000":
			url += "?benchmark=" + rate
		}
		opts := mygo.WindowOptions{
			Title: "MQ Desk", URL: url, Width: 1320, Height: 870, MinWidth: 390, MinHeight: 540,
			TitleBarStyle:     mygo.TitleBarHidden,
			TitleBarHeight:    36,
			HideWindowButtons: runtime.GOOS == "windows" || runtime.GOOS == "darwin",
		}
		window := mygo.NewWindow(opts)
		enableCloseToTray(window, store)
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
