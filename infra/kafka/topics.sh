#!/usr/bin/env bash
# Creates the Kafka topics. The broker does not create topics on its own, so
# every topic that a service publishes to has to be listed here.
# Run: bash infra/kafka/topics.sh
set -euo pipefail

CONTAINER="${KAFKA_CONTAINER:-polymarket-kafka}"
BOOTSTRAP="${KAFKA_BOOTSTRAP:-localhost:9092}"

DAY=86400000

# topic                          partitions  retention
TOPICS="
polymarket.users.registered      3           $((7 * DAY))
polymarket.users.logged_in       3           $((7 * DAY))
polymarket.users.disabled        3           $((30 * DAY))
polymarket.users.deleted         3           $((30 * DAY))
polymarket.listings.created      6           $((7 * DAY))
polymarket.listings.updated      6           $((7 * DAY))
polymarket.listings.sold         3           $((7 * DAY))
polymarket.listings.deleted      3           $((7 * DAY))
polymarket.payments.completed    3           $((30 * DAY))
polymarket.reviews.created       3           $((7 * DAY))
polymarket.notifications.send    6           $((7 * DAY))
"

echo "$TOPICS" | while read -r topic partitions retention; do
  [ -n "$topic" ] || continue
  docker exec "$CONTAINER" kafka-topics --bootstrap-server "$BOOTSTRAP" \
    --create --if-not-exists --topic "$topic" --partitions "$partitions" \
    --replication-factor 1 --config "retention.ms=$retention" </dev/null
done
