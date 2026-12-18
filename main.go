package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"
	"path/filepath"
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

func (d Desktop) Profiles() ([]storage.Profile, error) {
	return d.store.Profiles()
}

func (d Desktop) SaveProfile(settings storage.Settings, password string) error {
	return d.store.SaveProfile(settings, password)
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
		mygo.NewWindow(mygo.WindowOptions{Title: "MQDesk", URL: url, Frameless: true, Width: 1320, Height: 870, MinWidth: 390, MinHeight: 540})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
