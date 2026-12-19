package scheduler

import (
	"strings"
	"testing"
	"time"

	"mqdesk/internal/mqtt"
	"mqdesk/internal/storage"
)

type topicPublisher struct {
	topics  chan string
	release chan struct{}
}

func (*topicPublisher) ProfileOnline(string) bool { return true }
func (p *topicPublisher) PublishByProfile(_, topic string, _ byte, _ bool, _ string) (mqtt.Message, error) {
	p.topics <- topic
	<-p.release
	return mqtt.Message{Topic: topic}, nil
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
	pub := &topicPublisher{make(chan string, 3), make(chan struct{})}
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
