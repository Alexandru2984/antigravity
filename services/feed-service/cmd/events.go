package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/twmb/franz-go/pkg/kgo"
)

const (
	topicCreated = "polymarket.listings.created"
	topicDeleted = "polymarket.users.deleted"
	topicNotify  = "polymarket.notifications.send"
)

type Events struct {
	client  *kgo.Client
	follows *Follows
}

// newEvents does not wait for the brokers; the client keeps reconnecting.
func newEvents(brokers []string, follows *Follows) (*Events, error) {
	client, err := kgo.NewClient(
		kgo.SeedBrokers(brokers...),
		kgo.ConsumerGroup("feed-service"),
		kgo.ConsumeTopics(topicCreated, topicDeleted),
		kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()),
		kgo.DisableAutoCommit(),
	)
	if err != nil {
		return nil, err
	}
	return &Events{client: client, follows: follows}, nil
}

func (e *Events) run(ctx context.Context) {
	defer e.client.Close()
	for {
		fetches := e.client.PollFetches(ctx)
		if ctx.Err() != nil {
			return
		}
		fetches.EachError(func(topic string, _ int32, err error) {
			slog.Warn("events are unavailable", "topic", topic, "error", err)
		})
		fetches.EachRecord(func(record *kgo.Record) {
			// Skipping an event would lose it for good, so wait for Redis instead.
			for ctx.Err() == nil {
				notifications, err := e.follows.handle(ctx, record.Topic, record.Value)
				if err == nil {
					err = e.client.ProduceSync(ctx, notifications...).FirstErr()
				}
				if err == nil {
					break
				}
				slog.Error("event failed, retrying", "topic", record.Topic, "error", err)
				select {
				case <-ctx.Done():
				case <-time.After(5 * time.Second):
				}
			}
		})
		if ctx.Err() == nil {
			if err := e.client.CommitUncommittedOffsets(ctx); err != nil {
				slog.Warn("offsets were not committed", "error", err)
			}
		}
	}
}

// handle applies an event and returns the notifications it calls for.
func (f *Follows) handle(ctx context.Context, topic string, value []byte) ([]*kgo.Record, error) {
	switch topic {
	case topicDeleted:
		var event struct {
			UserID uuid.UUID `json:"user_id"`
		}
		if json.Unmarshal(value, &event) != nil || event.UserID == uuid.Nil {
			slog.Warn("skipped a malformed event", "topic", topic)
			return nil, nil
		}
		return nil, f.forget(ctx, event.UserID.String())

	case topicCreated:
		var listing struct {
			ID       string    `json:"id"`
			Title    string    `json:"title"`
			SellerID uuid.UUID `json:"seller_id"`
		}
		if json.Unmarshal(value, &listing) != nil || listing.ID == "" || listing.SellerID == uuid.Nil {
			slog.Warn("skipped a malformed event", "topic", topic)
			return nil, nil
		}
		var records []*kgo.Record
		err := f.eachFollower(ctx, listing.SellerID.String(), func(userID string) {
			body, _ := json.Marshal(map[string]any{
				"user_id": userID,
				"type":    "followed_seller_listing",
				"data": map[string]string{
					"listing_id": listing.ID,
					"title":      listing.Title,
					"seller_id":  listing.SellerID.String(),
				},
				"ts": time.Now().UTC(),
			})
			records = append(records, &kgo.Record{Topic: topicNotify, Key: []byte(userID), Value: body})
		})
		return records, err
	}
	return nil, nil
}
