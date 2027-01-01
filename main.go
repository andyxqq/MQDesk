package main

import (
	"context"
	"embed"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	"mqdesk/internal/mqtt"
	"mqdesk/internal/payload"
	"mqdesk/internal/scheduler"
	"mqdesk/internal/simulator"
	"mqdesk/internal/storage"
)

//go:embed frontend/dist/index.html
var assets embed.FS

//go:embed packaging/linux/MQDesk.png
var linuxIcon []byte

type Desktop struct {
	mqtt      *mqtt.Service
	store     *storage.Store
	scheduler *scheduler.Scheduler
}

func (d Desktop) ImportProfiles(profiles []storage.Profile) error {
	return d.store.ImportProfiles(profiles)
}

func (d Desktop) MoveProfiles(groups map[string]string) error {
	return d.store.MoveProfiles(groups)
}

func (d Desktop) Profiles() ([]storage.Profile, error) {
	// This is the single-window frontend's bootstrap call. A broken archive
	// must not prevent users from opening their connection settings.
	if err := d.store.BeginWorkspace(); err != nil {
		log.Printf("capture live archive boundary: %v", err)
	}
	return d.store.Profiles()
}

func (d Desktop) OpenRepository() error {
	return mygo.Shell.OpenExternal("https://github.com/andyxqq/MQDesk")
}

func (d Desktop) SaveProfile(settings storage.Settings, password string) error {
	return d.store.SaveProfile(settings, password)
}

func (d Desktop) DeleteProfile(id string) error {
	if d.scheduler != nil {
		if err := d.scheduler.RemoveProfile(id); err != nil {
			log.Printf("stop scheduled tasks for profile %q: %v", id, err)
		}
	}
	return d.store.DeleteProfile(id)
}

func (d Desktop) Drafts() ([]storage.Draft, error) {
	return d.store.Drafts()
}

func (d Desktop) SaveDraft(draft storage.Draft) error {
	return d.store.SaveDraft(draft)
}

func (d Desktop) PublishHistory(profileID string) ([]storage.HistoryEntry, error) {
	return d.store.PublishHistory(profileID)
}

func (d Desktop) Messages(ctx context.Context, profileID string, query storage.MessageQuery) ([]storage.Message, error) {
	return d.store.MessagesContext(ctx, profileID, query)
}

func (d Desktop) ClearLiveMessages(profileID string) error {
	return d.store.ClearLiveMessages(profileID)
}

func (d Desktop) ClearMessages(profileID string) error { return d.store.ClearMessages(profileID) }

func (d Desktop) ArchiveHealth(profileID string) storage.ArchiveHealth {
	return d.store.ArchiveHealth(profileID)
}

func (d Desktop) AcknowledgeArchiveError(failed int64) {
	d.store.AcknowledgeArchiveError(failed)
}

func (d Desktop) GetMessagePolicy() (storage.MessagePolicy, error) { return d.store.GetMessagePolicy() }

func (d Desktop) SaveMessagePolicy(policy storage.MessagePolicy) error {
	return d.store.SaveMessagePolicy(policy)
}

func (d Desktop) ScheduledTasks(profileID string) ([]scheduler.Task, error) {
	if d.scheduler == nil {
		return nil, nil
	}
	return d.scheduler.List(profileID)
}

func (d Desktop) SaveScheduledTask(task storage.ScheduledPublish) error {
	if err := d.store.SaveScheduledPublish(task); err != nil {
		return err
	}
	if d.scheduler != nil {
		d.scheduler.Reload(task)
	}
	return nil
}

func (d Desktop) DeleteScheduledTask(id string) error {
	if err := d.store.DeleteScheduledPublish(id); err != nil {
		return err
	}
	if d.scheduler != nil {
		d.scheduler.Remove(id)
	}
	return nil
}

func (d Desktop) RunScheduledTask(id string) error {
	if d.scheduler == nil {
		return errors.New("定时任务未启动")
	}
	return d.scheduler.RunNow(id)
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

func (d Desktop) SaveVariables(id string, variables map[string]string) error {
	return d.store.SaveVariables(id, variables)
}

func (d Desktop) SaveQuickCommands(id string, commands []storage.QuickCommand) error {
	return d.store.SaveQuickCommands(id, commands)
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

func (d Desktop) Connect(ctx context.Context, profileID, id string, cfg mqtt.Config, filters map[string]byte, channel *mygo.Channel[mqtt.Event]) error {
	return d.mqtt.Run(ctx, profileID, id, cfg, filters, channel.Send)
}

func (d Desktop) RetryNow(id string, attempt int) {
	d.mqtt.RetryNow(id, attempt)
}

func (d Desktop) SetSubscriptions(id string, filters map[string]byte) ([]mqtt.SubscriptionFailure, error) {
	return d.mqtt.SetSubscriptions(id, filters)
}

func exportPath(ctx context.Context, name string) (string, error) {
	name = filepath.Base(strings.TrimSpace(name))
	if name == "" || name == "." || name == string(filepath.Separator) {
		name = "mqdesk-export.json"
	}
	ext := filepath.Ext(name)
	opts := mygo.SaveDialogOptions{
		Parent:      mygo.CallerWindow(ctx),
		Title:       "选择导出位置",
		DefaultPath: name,
	}
	switch strings.ToLower(ext) {
	case ".json":
		opts.Filters = []mygo.FileFilter{{Name: "JSON 文件", Extensions: []string{"json"}}}
	case ".csv":
		opts.Filters = []mygo.FileFilter{{Name: "CSV 文件", Extensions: []string{"csv"}}}
	}
	path, err := mygo.Dialog.Save(opts)
	if err != nil || path == "" {
		return "", err
	}
	if ext != "" && filepath.Ext(path) == "" {
		path += ext
	}
	return path, nil
}

type ArchiveExport struct {
	Count int    `json:"count"`
	Path  string `json:"path"`
}

func (d Desktop) ExportMessages(ctx context.Context, profile string, q storage.MessageQuery, name string) (ArchiveExport, error) {
	path, err := exportPath(ctx, name)
	if err != nil || path == "" {
		return ArchiveExport{}, err
	}
	count, err := d.store.ExportMessages(ctx, profile, q, path, filepath.Ext(name) == ".csv")
	return ArchiveExport{Count: count, Path: path}, err
}

func (Desktop) SaveFile(ctx context.Context, name, content string) (string, error) {
	path, err := exportPath(ctx, name)
	if err != nil || path == "" {
		return "", err
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		return "", fmt.Errorf("无法写入导出文件：%w", err)
	}
	return path, nil
}

func (d Desktop) Publish(id, profileID, topic, format string, qos byte, retain bool, text string) (mqtt.Message, error) {
	raw, err := payload.Decode(format, text)
	if err != nil {
		return mqtt.Message{}, err
	}
	message, err := d.mqtt.Publish(id, topic, qos, retain, raw)
	if err != nil {
		return message, err
	}
	if profileID != "" {
		if _, historyErr := d.store.AddPublishHistory(storage.HistoryEntry{
			ProfileID: profileID,
			Topic:     topic,
			Payload:   text,
			Format:    format,
			QoS:       qos,
			Retain:    retain,
			SentAt:    time.Now().UnixMilli(),
		}); historyErr != nil {
			log.Printf("record publish history: %v", historyErr)
		}
	}
	return message, nil
}

func (Desktop) Stream(ctx context.Context, topic string, rate int, channel *mygo.Channel[[]simulator.Message]) error {
	return simulator.Stream(ctx, topic, rate, channel.Send)
}

func (Desktop) Ready() error {
	if os.Getenv("MQDESK_STARTUP_LOG") != "" {
		log.Printf("startup frontend-ready")
	}
	if file := os.Getenv("MQDESK_READY_FILE"); file != "" {
		return os.WriteFile(file, []byte(strconv.FormatInt(time.Now().UnixMilli(), 10)), 0600)
	}
	return nil
}

// trayIconPNG is a 32×32 PNG of the MQDesk Pulse M mark.
const trayIconPNG = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAEl0lEQVR4nL1XW2xUVRRd+5w7M3f6nL4tiohpiEpUEk2DQWuk1g9J9QvEF4kKmChN9Ed/NMSEH18xGBPw8dMP0FBj7IcxxhdKAjaYFIlEqhCDxmgLtJ3OdObeufeebfaZNlAtMJ0+1sdkZu45Z639vGcTBMwEIpavdTtGN5COb2EO14HNMnAIgAhlgRmkAagJKD0AQt9Y7sNevPd0gI0HNPo2RVQkV1z/6FANGlteh3K2AwSOPMBYcswbpEA6Aeg4OMh/H/oTWzPvLv8NO1mRfLQCrjc6/h25qds5d9YIv8gu3/JZwGysqxMpDROMsfE7xt5u+NkSpJ4Zfl9VNm/l3EgAUrEFI51ViAkpkXK4kD1mtLqH6nvO3Qcn+QUHuQiABGzxISKSDY7xxl9VzLwNkAS0Obg0INLsZwyxecoBuIMjX0KhllIBOCAo3ahATjNMMI9SK1sEwBErcMhzKTVFC1KY0yJoTqUm5FmfbbYslAhV6kKRmS8w1l4fs+ShmSlCnovARRGgFZDOMZ7tTOLgiym88VAVQnMhckIchECuwHbtggogsTYCUpWEns4K6e544k4Xa651kPMZji4St9QqrL7awXhubiLUFRcoIOMxum6KY3m9gmG2Ih5ud+GFRXEtNQqfP1+L/p5adN8aRyZfugh1Ocun4ypp170mYYmP/SENE9hwSxxX1SqMZw22rHPR1qyxLKXw1uZqJOOEyExVzBWqRl3qgSSZWJf1gMYqhc4bY/awlz6dxPE/Q6xs0uhYFYOjCI+vdW1lSFqsaFR45I4ExjLG/pbckLPmJIAZqHIJTdWERAzY3O6iuVph6J8IX/3k4+uTBbtOBLS3xdDWojH0d4i93+bt/z3rK3Bds0aNS2ioItQki6/X2eDMcDsBUQQkE8DBF1LWpeLKqoTcV4CPBjyEBcaXJwI81wXcf3Mcq1q0Pfyz4wXs6s/hybtc3NCqcWJXPYIIcBRw+FSA7t1pa5R45ZIeYAZiDjCaZXzzS9FK2ZDxGUdOB/jgkIfaeo1DvxYweKYYhq7VcSu6f9BHNm+wrTeDM+ciG75SQHU7zs7QJAkTMWx5ieUiSpJpwmMUQqAiAYykDV5+oBKvPFhpBR45FeDeN8dR7RLSebY5k5DX3NSZ4kXpoFRKDvBUYxGrxBNjOcb5LFuiuFNMzMqEwoGjPvywWG69hz0rTsJUmyTbF2TP6CTbMybys5P/LwdmKJMSvPip3BimTErGgdPDEfb94OO2FQ4+/tG3xNNu1wTo/+4tNQSlYlqMeMAmm77w31ygyts21WAkVKZ88qIAEoeVD9spy77NMSs2ZlLu7WUfMb95gRSBB0i7ck6JlbtQIIYxniLCfmiHIHPDUoFNRIkaYlC/qs5M7jNe+rCdWNjOYovNHkG7xEH2vHawU53pXekxxR6DKYzLxFIUUX5aXZ7bRFBxTfFqZYJg+/ndTUNKptT0O3W/R156PZvgqEwsIMfeAhYURCA3pUFqBJPDm9J7Wj7BRtZKRmQrYu81g8id7DJB/jWQ/gukL+p984GM6BLuWJrDYL+KMneP7mntE3L0UfQvSe0HjoqKTjgAAAAASUVORK5CYII="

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
	openWindow := func() {
		window.Show()
		if window.IsMinimized() {
			window.Restore()
		}
		window.Focus()
		removeTray()
	}
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{Label: "打开 MQ Desk", Click: func(*mygo.MenuItem, *mygo.Window) { openWindow() }},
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
			var lastClick time.Time
			tray.OnClick(func() {
				now := time.Now()
				if now.Sub(lastClick) <= 500*time.Millisecond {
					openWindow()
					return
				}
				lastClick = now
			})
		}
		event.PreventDefault()
		window.Hide()
	})
}

var createWindow = func(opts mygo.WindowOptions, _ *storage.Store) *mygo.Window {
	return mygo.NewWindow(opts)
}

func main() {
	prepareDesktop()
	startup := time.Now()
	startupLog := func(phase string) {
		if os.Getenv("MQDESK_STARTUP_LOG") != "" {
			log.Printf("startup %s +%s", phase, time.Since(startup).Round(time.Millisecond))
		}
	}
	web, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatal(err)
	}
	mygo.SetFrontend(web)
	startupLog("frontend")
	mygo.App.SetName("MQDesk")
	store, err := openStore()
	if err != nil {
		log.Fatal(err)
	}
	startupLog("store")
	defer store.Close()
	mqttService := &mqtt.Service{Record: store.RecordMessage, Sessions: store}
	scheduled := scheduler.New(store, mqttService)
	if err := scheduled.Start(); err != nil {
		log.Fatal(err)
	}
	startupLog("scheduler")
	defer scheduled.Close()
	desktop := Desktop{mqtt: mqttService, store: store, scheduler: scheduled}
	mygo.Bind(desktop)
	var sessionEnding bool
	mygo.App.OnWillQuit(func(e *mygo.QuitEvent) { sessionEnding = e.SessionEnding })
	mygo.App.OnQuit(func() {
		if !sessionEnding {
			if err := desktop.installOnExit(); err != nil {
				log.Printf("update on exit: %v", err)
			}
		}
	})
	mygo.App.WhenReady(func() {
		startupLog("app-ready")
		params := url.Values{}
		if prefs, err := store.GetPreferences(); err == nil {
			params.Set("theme", prefs.Theme)
			params.Set("lang", prefs.Language)
		}
		switch rate := os.Getenv("MQDESK_BENCHMARK"); rate {
		case "sample", "100", "1000":
			params.Set("benchmark", rate)
		}
		opts := mygo.WindowOptions{
			Title: "MQ Desk", URL: "/?" + params.Encode(), Width: 1320, Height: 870, MinWidth: 390, MinHeight: 540,
			Hidden:            true,
			TitleBarStyle:     mygo.TitleBarHidden,
			TitleBarHeight:    36,
			HideWindowButtons: runtime.GOOS == "windows" || runtime.GOOS == "darwin",
		}
		window := createWindow(opts, store)
		// Show the first page even if WebView never reports readiness.
		fallback := time.AfterFunc(5*time.Second, window.Show)
		window.OnReadyToShow(func() {
			if fallback.Stop() {
				window.Show()
			}
		})
		if runtime.GOOS == "linux" {
			if err := window.SetIcon(linuxIcon); err != nil {
				log.Printf("set window icon: %v", err)
			}
		}
		startupLog("window-created")
		enableCloseToTray(window, store)
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
