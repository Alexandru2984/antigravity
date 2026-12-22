<?php

namespace App\Services;

use App\Models\Review;
use Illuminate\Support\Facades\Log;
use RdKafka\Conf;
use RdKafka\Producer;
use Throwable;

class Events
{
    public function reviewCreated(Review $review): void
    {
        $this->publish([
            'polymarket.reviews.created' => [
                'event' => 'review.created',
                'review_id' => $review->id,
                'listing_id' => $review->listing_id,
                'seller_id' => $review->seller_id,
                'reviewer_id' => $review->reviewer_id,
                'rating' => $review->rating,
                'ts' => now()->toIso8601String(),
            ],
            'polymarket.notifications.send' => [
                'user_id' => $review->seller_id,
                'type' => 'review_received',
                'data' => [
                    'review_id' => $review->id,
                    'listing_id' => $review->listing_id,
                    'title' => $review->listing_title,
                    'rating' => $review->rating,
                ],
                'ts' => now()->toIso8601String(),
            ],
        ]);
    }

    /**
     * Best effort: the review is already stored, so a broken broker must not
     * turn the response into an error.
     *
     * @param  array<string, array<string, mixed>>  $messages  payloads by topic
     */
    private function publish(array $messages): void
    {
        try {
            $conf = new Conf;
            $conf->set('bootstrap.servers', (string) config('services.kafka_brokers'));
            $conf->set('message.timeout.ms', '3000');
            $producer = new Producer($conf);
            foreach ($messages as $topic => $payload) {
                $key = $payload['user_id'] ?? $payload['listing_id'];
                $producer->newTopic($topic)->produce(
                    RD_KAFKA_PARTITION_UA, 0, json_encode($payload, JSON_THROW_ON_ERROR), $key
                );
            }
            if ($producer->flush(3000) !== RD_KAFKA_RESP_ERR_NO_ERROR) {
                Log::error('Review events were not delivered in time');
            }
        } catch (Throwable $e) {
            Log::error('Review events were not delivered', ['exception' => $e]);
        }
    }
}
