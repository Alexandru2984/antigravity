package main

import (
	"context"
	"errors"

	"github.com/redis/go-redis/v9"
)

const maxFollows = 500

var errTooManyFollows = errors.New("too many follows")

// Follows stores the relation in both directions: `follows:<user>` holds the
// sellers a user follows and `followers:<seller>` the users following a seller.
type Follows struct {
	redis *redis.Client
}

func (f *Follows) add(ctx context.Context, userID, sellerID string) error {
	count, err := f.redis.SCard(ctx, "follows:"+userID).Result()
	if err != nil {
		return err
	}
	if count >= maxFollows {
		return errTooManyFollows
	}
	_, err = f.redis.TxPipelined(ctx, func(tx redis.Pipeliner) error {
		tx.SAdd(ctx, "follows:"+userID, sellerID)
		tx.SAdd(ctx, "followers:"+sellerID, userID)
		return nil
	})
	return err
}

func (f *Follows) remove(ctx context.Context, userID, sellerID string) error {
	_, err := f.redis.TxPipelined(ctx, func(tx redis.Pipeliner) error {
		tx.SRem(ctx, "follows:"+userID, sellerID)
		tx.SRem(ctx, "followers:"+sellerID, userID)
		return nil
	})
	return err
}

func (f *Follows) following(ctx context.Context, userID string) ([]string, error) {
	return f.redis.SMembers(ctx, "follows:"+userID).Result()
}

func (f *Follows) followerCount(ctx context.Context, sellerID string) (int64, error) {
	return f.redis.SCard(ctx, "followers:"+sellerID).Result()
}

// eachFollower walks the followers in batches, as popular sellers have many.
func (f *Follows) eachFollower(ctx context.Context, sellerID string, visit func(userID string)) error {
	// SSCAN may return an element more than once.
	seen := map[string]struct{}{}
	iterator := f.redis.SScan(ctx, "followers:"+sellerID, 0, "", 500).Iterator()
	for userID := range iterator.Vals(ctx) {
		if _, again := seen[userID]; !again {
			seen[userID] = struct{}{}
			visit(userID)
		}
	}
	return iterator.Err()
}

// forget erases a deleted account in both roles.
func (f *Follows) forget(ctx context.Context, userID string) error {
	sellers, err := f.following(ctx, userID)
	if err != nil {
		return err
	}
	followers, err := f.redis.SMembers(ctx, "followers:"+userID).Result()
	if err != nil {
		return err
	}
	_, err = f.redis.TxPipelined(ctx, func(tx redis.Pipeliner) error {
		for _, seller := range sellers {
			tx.SRem(ctx, "followers:"+seller, userID)
		}
		for _, follower := range followers {
			tx.SRem(ctx, "follows:"+follower, userID)
		}
		tx.Del(ctx, "follows:"+userID, "followers:"+userID)
		return nil
	})
	return err
}
