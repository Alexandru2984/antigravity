//! Reacts to account events from auth-service.

use anyhow::Result;
use rdkafka::{
    config::ClientConfig,
    consumer::{CommitMode, Consumer, StreamConsumer},
    Message,
};
use serde::Deserialize;
use std::time::Duration;
use uuid::Uuid;

use crate::AppState;

const DELETED: &str = "polymarket.users.deleted";
const DISABLED: &str = "polymarket.users.disabled";

#[derive(Deserialize)]
struct UserEvent {
    user_id: Uuid,
}

pub fn subscribe(brokers: &str) -> Result<StreamConsumer> {
    let consumer: StreamConsumer = ClientConfig::new()
        .set("bootstrap.servers", brokers)
        .set("group.id", "listing-service")
        .set("auto.offset.reset", "earliest")
        .set("enable.auto.commit", "false")
        .create()?;
    consumer.subscribe(&[DELETED, DISABLED])?;
    Ok(consumer)
}

pub async fn run(consumer: StreamConsumer, state: AppState) {
    loop {
        let message = match consumer.recv().await {
            Ok(message) => message,
            Err(error) => {
                tracing::warn!(%error, "account events are unavailable");
                tokio::time::sleep(Duration::from_secs(5)).await;
                continue;
            }
        };

        let event = message
            .payload()
            .and_then(|body| serde_json::from_slice::<UserEvent>(body).ok());
        match event {
            // Malformed messages will not improve by retrying, so skip them.
            None => tracing::error!(topic = message.topic(), "ignoring malformed account event"),
            Some(UserEvent { user_id }) => {
                while let Err(error) = handle(&state, message.topic(), user_id).await {
                    tracing::error!(%error, "account event failed, retrying");
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            }
        }

        if let Err(error) = consumer.commit_message(&message, CommitMode::Async) {
            tracing::warn!(%error, "offset was not committed");
        }
    }
}

/// Idempotent, because Kafka may deliver an event more than once.
pub async fn handle(state: &AppState, topic: &str, user_id: Uuid) -> crate::error::Result<()> {
    let repo = &state.repo;
    let gone = match topic {
        DELETED => {
            repo.erase_offers_of(user_id).await?;
            repo.erase_favorites_of(user_id).await?;
            repo.erase_saved_searches_of(user_id).await?;
            repo.erase_listings_of(user_id).await?
        }
        DISABLED => {
            let ids = repo.expire_listings_of(user_id).await?;
            repo.close_offers(&ids).await?;
            ids
        }
        _ => return Ok(()),
    };
    for id in gone {
        state.events.listing_deleted(&id.to_hex(), user_id);
    }
    Ok(())
}
