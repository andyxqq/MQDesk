package scheduler

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"mqdesk/internal/mqtt"
	"mqdesk/internal/payload"
	"mqdesk/internal/storage"
)

type Publisher interface {
	ProfileOnline(profileID string) bool
	PublishByProfile(profileID, topic string, qos byte, retain bool, text string) (mqtt.Message, error)
}

type Task struct {
	storage.ScheduledPublish
	NextRun   int64  `json:"nextRun"`
	LastRun   int64  `json:"lastRun"`
	LastError string `json:"lastError"`
}

type taskStatus struct {
	NextRun   int64
	LastRun   int64
	LastError string
}

type running struct {
	ctx       context.Context
	cancel    context.CancelFunc
	done      chan struct{}
	profileID string
}

type Scheduler struct {
	store     *storage.Store
	publisher Publisher
	counter   *payload.TemplateCounter

	mu     sync.RWMutex
	tasks  map[string]*running
	status map[string]taskStatus
	wg     sync.WaitGroup
}

func New(store *storage.Store, publisher Publisher) *Scheduler {
	return &Scheduler{
		store:     store,
		publisher: publisher,
		counter:   payload.NewTemplateCounter(),
		tasks:     make(map[string]*running),
		status:    make(map[string]taskStatus),
	}
}

func (s *Scheduler) Start() error {
	tasks, err := s.store.ScheduledPublishes("")
	if err != nil {
		return err
	}
	for _, task := range tasks {
		if task.Enabled {
			s.Reload(task)
		}
	}
	return nil
}

func (s *Scheduler) Close() {
	s.mu.Lock()
	for id, run := range s.tasks {
		run.cancel()
		delete(s.tasks, id)
	}
	s.mu.Unlock()
	s.wg.Wait()
}

func (s *Scheduler) Reload(task storage.ScheduledPublish) {
	s.mu.Lock()
	old := s.tasks[task.ID]
	if old != nil {
		old.cancel()
		delete(s.tasks, task.ID)
	}
	var next *running
	if task.Enabled {
		ctx, cancel := context.WithCancel(context.Background())
		next = &running{ctx: ctx, cancel: cancel, done: make(chan struct{}), profileID: task.ProfileID}
		s.tasks[task.ID] = next
	} else if status, ok := s.status[task.ID]; ok {
		status.NextRun = 0
		s.status[task.ID] = status
	}
	s.mu.Unlock()
	if next != nil {
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			defer close(next.done)
			s.run(task, next)
		}()
	}
}

func (s *Scheduler) Remove(id string) {
	s.mu.Lock()
	if run := s.tasks[id]; run != nil {
		run.cancel()
		delete(s.tasks, id)
	}
	delete(s.status, id)
	s.mu.Unlock()
}

func (s *Scheduler) RemoveProfile(profileID string) error {
	tasks, err := s.store.ScheduledPublishes(profileID)
	if err != nil {
		return err
	}
	for _, task := range tasks {
		s.Remove(task.ID)
	}
	return nil
}

func (s *Scheduler) List(profileID string) ([]Task, error) {
	tasks, err := s.store.ScheduledPublishes(profileID)
	if err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]Task, 0, len(tasks))
	for _, task := range tasks {
		view := Task{ScheduledPublish: task}
		if status, ok := s.status[task.ID]; ok {
			view.NextRun = status.NextRun
			view.LastRun = status.LastRun
			view.LastError = status.LastError
		}
		if !task.Enabled || !s.publisher.ProfileOnline(task.ProfileID) {
			view.NextRun = 0
		}
		result = append(result, view)
	}
	return result, nil
}

func (s *Scheduler) RunNow(id string) error {
	tasks, err := s.store.ScheduledPublishes("")
	if err != nil {
		return err
	}
	for _, task := range tasks {
		if task.ID == id {
			_, err := s.publish(task, nil)
			if err != nil {
				return err
			}
			return nil
		}
	}
	return fmt.Errorf("定时任务不存在")
}

func (s *Scheduler) run(task storage.ScheduledPublish, r *running) {
	interval := time.Duration(task.IntervalMs) * time.Millisecond
	for {
		if r.ctx.Err() != nil {
			return
		}
		if !s.publisher.ProfileOnline(task.ProfileID) {
			s.setNext(task.ID, r, 0)
			if !sleep(r.ctx, 500*time.Millisecond) {
				return
			}
			continue
		}
		next := time.Now().Add(interval)
		s.setNext(task.ID, r, next.UnixMilli())
		timer := time.NewTimer(interval)
		select {
		case <-r.ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
		if r.ctx.Err() != nil {
			return
		}
		if !s.publisher.ProfileOnline(task.ProfileID) {
			continue
		}
		if _, err := s.publish(task, r); errors.Is(err, mqtt.ErrOffline) {
			s.setNext(task.ID, r, 0)
		}
	}
}

type clientIDProvider interface {
	ProfileClientID(profileID string) string
}

func (s *Scheduler) publish(task storage.ScheduledPublish, r *running) (mqtt.Message, error) {
	var result mqtt.Message
	useTemplate := task.PayloadTemplate && (task.Format == "Text" || task.Format == "JSON")
	renderedPayload := task.Payload
	resolvedTopic := task.Topic
	err := s.store.WithScheduledProfile(task.ProfileID, task.Topic, useTemplate, func(settings storage.Settings, topic string) error {
		resolvedTopic = topic
		var raw string
		var err error
		if useTemplate {
			clientID := settings.Client
			if provider, ok := s.publisher.(clientIDProvider); ok {
				if active := provider.ProfileClientID(task.ProfileID); active != "" {
					clientID = active
				}
			}
			key := task.ProfileID + "\x00scheduled:" + task.ID
			renderedPayload, err = payload.RenderTemplate(task.Payload, payload.TemplateOptions{
				Format:        task.Format,
				Variables:     settings.Variables,
				ClientID:      clientID,
				Consume:       true,
				PeekIncrement: func() int64 { return s.counter.Peek(key) },
				NextIncrement: func() int64 { return s.counter.Next(key) },
			})
			if err != nil {
				return err
			}
			raw = renderedPayload
		} else {
			raw, err = payload.Decode(task.Format, task.Payload)
			if err != nil {
				return err
			}
		}
		result, err = s.publisher.PublishByProfile(task.ProfileID, topic, task.QoS, task.Retain, raw)
		return err
	})
	if err != nil {
		if !errors.Is(err, mqtt.ErrOffline) {
			s.setResult(task.ID, r, time.Now().UnixMilli(), err.Error())
		}
		return mqtt.Message{}, err
	}
	if _, historyErr := s.store.AddPublishHistory(storage.HistoryEntry{
		ProfileID: task.ProfileID,
		Topic:     resolvedTopic,
		Payload:   renderedPayload,
		Format:    task.Format,
		QoS:       task.QoS,
		Retain:    task.Retain,
		SentAt:    time.Now().UnixMilli(),
	}); historyErr != nil {
		log.Printf("record scheduled publish history: %v", historyErr)
	}
	s.setResult(task.ID, r, time.Now().UnixMilli(), "")
	return result, nil
}

func (s *Scheduler) setNext(id string, r *running, next int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r != nil && s.tasks[id] != r {
		return
	}
	status := s.status[id]
	status.NextRun = next
	s.status[id] = status
}

func (s *Scheduler) setResult(id string, r *running, at int64, errText string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r != nil && s.tasks[id] != r {
		return
	}
	status := s.status[id]
	status.LastRun = at
	status.LastError = errText
	s.status[id] = status
}

func sleep(ctx context.Context, duration time.Duration) bool {
	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
