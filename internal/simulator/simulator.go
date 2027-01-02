package simulator

import (
	"context"
	"fmt"
	"math/rand/v2"
	"sync/atomic"
	"time"
)

type Message struct {
	ID        string `json:"id"`
	Sent      bool   `json:"sent"`
	Topic     string `json:"topic"`
	QoS       int    `json:"qos"`
	Retain    bool   `json:"retain"`
	Stamp     string `json:"stamp"`
	Timestamp int64  `json:"timestamp"`
	Text      string `json:"text"`
}

var sequence atomic.Uint64

// Stream sends one sample every 1.5 seconds, or batches samples for a replay.
func Stream(ctx context.Context, topic string, rate int, send func([]Message) error) error {
	interval, count := 1500*time.Millisecond, 1
	switch rate {
	case 100, 1000:
		interval, count = 100*time.Millisecond, rate/10
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case now := <-ticker.C:
			stamp := now.Format("15:04:05.000")
			batch := make([]Message, count)
			for i := range batch {
				batch[i] = Message{
					ID: fmt.Sprintf("go-%d", sequence.Add(1)), Topic: topic, Stamp: stamp, Timestamp: now.UnixMilli(),
					Text: fmt.Sprintf(`{"temperature":%.1f,"humidity":58,"pressure":101.3}`, 22+rand.Float64()*5),
				}
			}
			if err := send(batch); err != nil {
				return err
			}
		}
	}
}
