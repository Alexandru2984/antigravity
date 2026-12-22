//! Reacts to account events from auth-service and to completed payments.

use anyhow::Result;
use rdkafka::{
    config::ClientConfig,
    consumer::{CommitMode, Consumer, StreamConsumer},
    Message,
};
use serde::Deserialize;
use std::time::Duration;
use uuid::Uuid;

use crate::{error::AppError, handlers::listings::close_offers, AppState};

const DELETED: &str = "polymarket.users.deleted";
const DISABLED: &str = "polymarket.users.disabled";

const PAID: &str = "polymarket.payments.completed";

#[derive(Debug)]
pub enum Event {
    Disabled(Uuid),
    Deleted(Uuid),
    Paid(Payment),
}

#[derive(Debug, Deserialize)]
pub struct Payment {
    pub listing_id: String,
    pub buyer_id: Uuid,
    pub amount: i64,
}

impl Event {
    pub fn parse(topic: &str, body: &[u8]) -> Option<Self> {
        #[derive(Deserialize)]
        struct UserEvent {
            user_id: Uuid,
        }
        let user = || serde_json::from_slice::<UserEvent>(body).ok();
        match topic {
            DELETED => user().map(|event| Event::Deleted(event.user_id)),
            DISABLED => user().map(|event| Event::Disabled(event.user_id)),
            PAID => serde_json::from_slice(body).ok().map(Event::Paid),
            _ => None,
        }
    }
}

pub fn subscribe(brokers: &str) -> Result<StreamConsumer> {
    let consumer: StreamConsumer = ClientConfig::new()
        .set("bootstrap.servers", brokers)
        .set("group.id", "listing-service")
        .set("auto.offset.reset", "earliest")
        .set("enable.auto.commit", "false")
        .create()?;
    consumer.subscribe(&[DELETED, DISABLED, PAID])?;
    Ok(consumer)
}

pub async fn run(consumer: StreamConsumer, state: AppState) {
    loop {
        let message = match consumer.recv().await {
            Ok(message) => message,
            Err(error) => {
                // librdkafka reconnects by itself and queues one error per attempt.
                // Waiting here would delay the events behind them after an outage.
                tracing::warn!(%error, "events are unavailable");
                continue;
            }
        };

        let event = message
            .payload()
            .and_then(|body| Event::parse(message.topic(), body));
        match event {
            // Malformed messages will not improve by retrying, so skip them.
            None => tracing::error!(topic = message.topic(), "ignoring malformed event"),
            Some(event) => {
                while let Err(error) = handle(&state, &event).await {
                    tracing::error!(%error, "event failed, retrying");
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
pub async fn handle(state: &AppState, event: &Event) -> Result<(), AppError> {
    let repo = &state.repo;
    let (user_id, gone) = match event {
        Event::Paid(payment) => return paid(state, payment).await,
        &Event::Deleted(user_id) => {
            repo.erase_offers_of(user_id).await?;
            repo.erase_favorites_of(user_id).await?;
            repo.erase_saved_searches_of(user_id).await?;
            (user_id, repo.erase_listings_of(user_id).await?)
        }
        &Event::Disabled(user_id) => {
            let ids = repo.expire_listings_of(user_id).await?;
            repo.close_offers(&ids).await?;
            (user_id, ids)
        }
    };
    for id in gone {
        state.events.listing_deleted(&id.to_hex(), user_id);
    }
    Ok(())
}

/// Takes a listing that was paid for online off the market.
async fn paid(state: &AppState, payment: &Payment) -> Result<(), AppError> {
    let listing = match state.repo.find_listing(&payment.listing_id).await {
        // The seller may have deleted it, or the account, in the meantime.
        Err(AppError::NotFound | AppError::Validation(_)) => return Ok(()),
        found => found?,
    };
    state
        .repo
        .record_purchase(&listing, payment.buyer_id, payment.amount)
        .await?;
    match state
        .repo
        .mark_sold(&payment.listing_id, listing.seller_id)
        .await
    {
        Ok(listing) => {
            state.events.listing("sold", &listing);
            close_offers(state, &listing).await
        }
        Err(AppError::NotFound) => Ok(()), // already sold
        Err(error) => Err(error),
    }
}
