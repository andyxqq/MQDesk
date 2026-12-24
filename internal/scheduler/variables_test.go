package scheduler

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"mqdesk/internal/mqtt"
	"mqdesk/internal/storage"
)

type topicPublisher struct {
	topics   chan string
	payloads chan string
	release  chan struct{}
	clientID string
}

func (*topicPublisher) ProfileOnline(string) bool        { return true }
func (p *topicPublisher) ProfileClientID(string) string  { return p.clientID }
func (p *topicPublisher) PublishByProfile(_, topic string, _ byte, _ bool, text string) (mqtt.Message, error) {
	p.topics <- topic
	if p.payloads != nil {
		p.payloads <- text
	}
	<-p.release
	return mqtt.Message{Topic: topic, Text: text}, nil
}

func TestScheduledVariableSwitch(t *testing.T) {
	store, err := storage.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.SaveProfile(storage.Settings{ID: "p", Variables: map[string]string{"sn": "one"}}, ""); err != nil {
		t.Fatal(err)
	}
	task := storage.ScheduledPublish{ID: "task", ProfileID: "p", Topic: "${sn}/cmd", Format: "Text", IntervalMs: 1000}
	if err := store.SaveScheduledPublish(task); err != nil {
		t.Fatal(err)
	}
	pub := &topicPublisher{topics: make(chan string, 3), release: make(chan struct{})}
	s := New(store, pub)
	done := make(chan error, 1)
	go func() { done <- s.RunNow(task.ID) }()
	select {
	case got := <-pub.topics:
		if got != "one/cmd" {
			t.Fatal(got)
		}
	case err := <-done:
		t.Fatalf("no publish: %v", err)
	case <-time.After(time.Second):
		t.Fatal("publish timed out")
	}
	switched := make(chan error, 1)
	go func() { switched <- store.SaveVariables("p", map[string]string{"sn": "two"}) }()
	select {
	case err := <-switched:
		close(pub.release)
		t.Fatalf("switch overtook publish: %v", err)
	case <-time.After(30 * time.Millisecond):
		close(pub.release)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if err := <-switched; err != nil {
		t.Fatal(err)
	}
	if err := s.RunNow(task.ID); err != nil {
		t.Fatal(err)
	}
	if got := <-pub.topics; got != "two/cmd" {
		t.Fatal(got)
	}
	if err := store.SaveVariables("p", nil); err != nil {
		t.Fatal(err)
	}
	if err := s.RunNow(task.ID); err == nil || !strings.Contains(err.Error(), "sn") || len(pub.topics) != 0 {
		t.Fatalf("missing variable: %v", err)
	}
	tasks, err := s.List("p")
	if err != nil || len(tasks) != 1 || tasks[0].Topic != task.Topic || !strings.Contains(tasks[0].LastError, "sn") {
		t.Fatalf("tasks: %+v %v", tasks, err)
	}
	history, err := store.PublishHistory("p")
	if err != nil || len(history) != 2 || history[0].Topic != "two/cmd" || history[1].Topic != "one/cmd" {
		t.Fatalf("history: %+v %v", history, err)
	}
}

func TestScheduledPayloadTemplate(t *testing.T) {
	store, err := storage.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.SaveProfile(storage.Settings{ID: "p", Client: "cfg-cid", Variables: map[string]string{"deviceId": "dev-1"}}, ""); err != nil {
		t.Fatal(err)
	}
	task := storage.ScheduledPublish{
		ID:              "tpl-task",
		ProfileID:       "p",
		Topic:           "telemetry/${deviceId}",
		Payload:         `{"deviceId":"${deviceId}","clientId":"${$clientId}","seq":${$increment},"temp":${$randomInt(20,25)}}`,
		PayloadTemplate: true,
		Format:          "JSON",
		IntervalMs:      1000,
	}
	if err := store.SaveScheduledPublish(task); err != nil {
		t.Fatal(err)
	}
	release := make(chan struct{})
	close(release)
	pub := &topicPublisher{topics: make(chan string, 5), payloads: make(chan string, 5), release: release, clientID: "live-cid"}
	s := New(store, pub)

	if err := s.RunNow(task.ID); err != nil {
		t.Fatal(err)
	}
	raw1 := <-pub.payloads
	var d1 map[string]any
	if err := json.Unmarshal([]byte(raw1), &d1); err != nil {
		t.Fatal(err)
	}
	if d1["deviceId"] != "dev-1" || d1["clientId"] != "live-cid" || d1["seq"] != float64(1) {
		t.Fatalf("unexpected first payload: %s", raw1)
	}

	// Update variable and delete variable to verify failure stops publish without consuming seq.
	if err := store.SaveVariables("p", nil); err != nil {
		t.Fatal(err)
	}
	if err := s.RunNow(task.ID); err == nil || !strings.Contains(err.Error(), "deviceId") || len(pub.payloads) != 0 {
		t.Fatalf("expected missing variable failure: %v", err)
	}
	tasks, err := s.List("p")
	if err != nil || !strings.Contains(tasks[0].LastError, "deviceId") || !tasks[0].PayloadTemplate {
		t.Fatalf("unexpected task state: %+v %v", tasks, err)
	}

	// Restore variable with a new value; seq should resume at 2 and history holds rendered payloads.
	if err := store.SaveVariables("p", map[string]string{"deviceId": "dev-2"}); err != nil {
		t.Fatal(err)
	}
	if err := s.RunNow(task.ID); err != nil {
		t.Fatal(err)
	}
	raw2 := <-pub.payloads
	var d2 map[string]any
	if err := json.Unmarshal([]byte(raw2), &d2); err != nil {
		t.Fatal(err)
	}
	if d2["deviceId"] != "dev-2" || d2["seq"] != float64(2) {
		t.Fatalf("unexpected second payload: %s", raw2)
	}
	history, err := store.PublishHistory("p")
	if err != nil || len(history) != 2 || history[0].Payload != raw2 || history[1].Payload != raw1 {
		t.Fatalf("history must store rendered payloads: %+v %v", history, err)
	}
}
