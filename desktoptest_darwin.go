//go:build desktoptest

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/egoist/mygo"
	"mqdesk/internal/storage"
)

func init() {
	if os.Getenv("MQDESK_DATA_DIR") == "" {
		log.Fatal("desktoptest requires an isolated MQDESK_DATA_DIR")
	}
	createWindow = func(opts mygo.WindowOptions, store *storage.Store) *mygo.Window {
		opts.Page.Session = mygo.NewEphemeralSession()
		opts.Page.DevTools = mygo.DevToolsEnabled
		if port := os.Getenv("MQDESK_TEST_PORT"); port != "" {
			checkDesktop(store.SaveProfile(storage.Settings{ID: "local", Name: "Local MQTT", Host: "127.0.0.1", Port: port, Protocol: "mqtt", Version: "3.1.1", Client: "mqdesk-local", Clean: true, Timeout: "10", KeepAlive: "60", Interval: "1"}, ""))
			checkDesktop(store.SaveSubscriptions("local", []storage.Subscription{{Topic: "mqdesk/#", Enabled: true, QoS: 1}}))
		}
		w := mygo.NewWindow(opts)
		if os.Getenv("MQDESK_DEBUG") != "1" {
			w.OnReadyToShow(func() { go verifyDesktop(w, store) })
		}
		return w
	}
}

func checkDesktop(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func verifyDesktop(w *mygo.Window, store *storage.Store) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	eval := func(js string) any {
		v, err := w.Page().EvalContext(ctx, js)
		if err != nil {
			log.Fatalf("%s: %v", js, err)
		}
		return v
	}
	wait := func(js string) {
		for eval(`Boolean(`+js+`)`) != true {
			time.Sleep(100 * time.Millisecond)
		}
	}
	shot := func(name string) {
		if !w.IsVisible() {
			log.Fatal("window hidden")
		}
		// WKWebView can snapshot the previous frame immediately after a DOM change.
		eval(`window.shotReady=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.shotReady=true})); true`)
		wait(`window.shotReady && !document.getAnimations().some(a=>a.playState==='running' && a.effect.getTiming().iterations!==Infinity)`)
		png, err := w.CapturePage()
		checkDesktop(err)
		checkDesktop(os.WriteFile(filepath.Join(os.Getenv("MQDESK_TEST_SHOTS"), name+".png"), png, 0600))
	}
	wait(`window.mygo && document.querySelector('main, aside')`)
	rate := os.Getenv("MQDESK_BENCHMARK")
	switch rate {
	case "sample":
		wait(`document.querySelector('.messages[data-message-count="24"]')`)
		shot(rate)
		eval(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='模拟推送' || b.title==='模拟推送').click()`)
		wait(`document.querySelector('.messages[data-message-count="25"]')`)
	case "100", "1000":
		wait(`document.querySelector('.messages[data-message-count="100000"]')`)
		eval(`document.querySelector('.messages').scrollTop = 1e8`)
		wait(`document.querySelector('article[data-index="99999"]') && document.querySelectorAll('article[data-index]').length < 60`)
		shot(rate)
	default:
		wait(`document.querySelector('.nav[aria-label="Local MQTT"]')`)
		eval(`document.querySelector('.nav[aria-label="Local MQTT"]').click()`)
		wait(`document.querySelector('.connection .btn.primary')`)
		eval(`document.querySelector('.connection .btn.primary').click()`)
		wait(`document.querySelector('.connection .online') && document.querySelector('.publish .primary:enabled')`)
		eval(`(()=>{const input=document.querySelector('.publish header input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'mqdesk/test');input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
		wait(`document.querySelector('.publish header input').value==='mqdesk/test'`)
		eval(`document.querySelector('.cm-content').focus(); document.execCommand('insertText',false,'{"test":42}')`)
		wait(`document.querySelector('.cm-content').textContent.includes('42')`)
		eval(`document.querySelector('.publish .primary').click()`)
		wait(`document.querySelector('article .rx') && document.querySelector('article .tx')`)
		rows, err := store.Messages("local", storage.MessageQuery{Limit: 10})
		checkDesktop(err)
		if len(rows) != 2 || rows[0].Sent == rows[1].Sent || rows[0].Topic != "mqdesk/test" || rows[1].Topic != rows[0].Topic || rows[0].Text != `{"test":42}` || rows[1].Text != rows[0].Text {
			log.Fatalf("unexpected archive: %+v", rows)
		}
		shot("mqtt")
		w.SetSize(390, 540)
		wait(`innerWidth===390 && document.querySelector('.archive-status button')?.offsetWidth`)
		wait(`(()=>{const b=document.querySelector('.archive-status button'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`)
		eval(`document.querySelector('.archive-status button').click()`)
		wait(`document.querySelector('.archive-health')?.offsetWidth`)
		shot("archive")
	}
	fmt.Println("PASS WKWebView")
	mygo.App.Quit()
}
