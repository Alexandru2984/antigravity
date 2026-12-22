use anyhow::Result;
use chrono::Utc;
use rdkafka::{
    config::ClientConfig,
    producer::{FutureProducer, FutureRecord},
    util::Timeout,
};
use serde_json::{json, Value};
use std::time::Duration;
use uuid::Uuid;

use crate::models::{Listing, ListingResponse};

/// Publishes domain events. Delivery happens in the background: a slow or absent
/// broker must not make a successful write look failed.
#[derive(Clone)]
pub enum Events {
    Kafka(FutureProducer),
    #[cfg(test)]
    Memory(std::sync::Arc<std::sync::Mutex<Vec<(String, Value)>>>),
}

impl Events {
    pub fn kafka(brokers: &str) -> Result<Self> {
        let producer: FutureProducer = ClientConfig::new()
            .set("bootstrap.servers", brokers)
            .set("message.timeout.ms", "10000")
            .set("acks", "1")
            .create()?;
        Ok(Self::Kafka(producer))
    }

    /// `polymarket.listings.<action>`, carrying the whole public document so that
    /// consumers such as search never have to call back.
    pub fn listing(&self, action: &str, listing: &Listing) {
        let response = ListingResponse::from(listing.clone());
        let key = response.id.clone();
        let mut payload = json!(response);
        payload["event"] = json!(format!("listing.{action}"));
        payload["updated_at"] = json!(listing.updated_at);
        payload["ts"] = json!(Utc::now());
        self.publish(format!("polymarket.listings.{action}"), key, payload);
    }

    pub fn listing_deleted(&self, id: &str, seller_id: Uuid) {
        self.publish(
            "polymarket.listings.deleted".into(),
            id.into(),
            json!({ "event": "listing.deleted", "id": id, "seller_id": seller_id, "ts": Utc::now() }),
        );
    }

    /// Asks notification-service to tell a user something. The wording is up to
    /// the client, which knows the user's language.
    pub fn notify(&self, user_id: Uuid, kind: &str, data: Value) {
        self.publish(
            "polymarket.notifications.send".into(),
            user_id.to_string(),
            json!({ "user_id": user_id, "type": kind, "data": data, "ts": Utc::now() }),
        );
    }

    fn publish(&self, topic: String, key: String, payload: Value) {
        match self {
            Events::Kafka(producer) => {
                let producer = producer.clone();
                tokio::spawn(async move {
                    let body = payload.to_string();
                    let record = FutureRecord::to(&topic).payload(&body).key(&key);
                    if let Err((error, _)) = producer
                        .send(record, Timeout::After(Duration::from_secs(5)))
                        .await
                    {
                        tracing::error!(%topic, %error, "event could not be delivered");
                    }
                });
            }
            #[cfg(test)]
            Events::Memory(log) => log.lock().unwrap().push((topic, payload)),
        }
    }
}
