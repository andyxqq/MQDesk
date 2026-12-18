package main

import (
	"context"
	"embed"
	"io/fs"
	"log"
	"os"
	"strconv"
	"time"

	"github.com/egoist/mygo"
	"mqdesk/internal/simulator"
)

//go:embed frontend/dist/index.html
var assets embed.FS

type Desktop struct{}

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
	mygo.Bind(Desktop{})
	mygo.App.WhenReady(func() {
		url := "/"
		switch rate := os.Getenv("MQDESK_BENCHMARK"); rate {
		case "100", "1000":
			url += "?benchmark=" + rate
		}
		mygo.NewWindow(mygo.WindowOptions{Title: "MQDesk", URL: url, Width: 1320, Height: 870, MinWidth: 390, MinHeight: 540})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
