use bson::{doc, oid::ObjectId, Bson};
use chrono::Utc;
use futures::TryStreamExt;
use mongodb::options::ReturnDocument;
use uuid::Uuid;

use super::{parse_id, uuid_bson, Repo};
use crate::{
    error::{AppError, Result},
    models::{Listing, Offer, OfferStatus, Paging},
};

const MAX_OFFERS_PER_LISTING: u64 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfferRole {
    Buyer,
    Seller,
}

impl OfferRole {
    fn field(self) -> &'static str {
        match self {
            OfferRole::Buyer => "buyer_id",
            OfferRole::Seller => "seller_id",
        }
    }
}

impl Repo {
    pub async fn create_offer(
        &self,
        listing: &Listing,
        buyer_id: Uuid,
        amount: i64,
        message: Option<String>,
    ) -> Result<Offer> {
        let listing_id = listing.id.ok_or(AppError::NotFound)?;
        let previous = doc! { "listing_id": listing_id, "buyer_id": uuid_bson(buyer_id) };
        if self.offers.count_documents(previous).await? >= MAX_OFFERS_PER_LISTING {
            return Err(AppError::invalid(
                "You have made too many offers for this listing",
            ));
        }

        let now = Utc::now();
        let mut offer = Offer {
            id: None,
            listing_id,
            seller_id: listing.seller_id,
            buyer_id,
            amount,
            currency: listing.currency,
            message: message
                .map(|text| text.trim().to_string())
                .filter(|text| !text.is_empty()),
            status: OfferStatus::Pending,
            created_at: now,
            updated_at: now,
        };
        match self.offers.insert_one(&offer).await {
            Ok(result) => {
                offer.id = result.inserted_id.as_object_id();
                Ok(offer)
            }
            Err(error) if AppError::is_duplicate_key(&error) => Err(AppError::Conflict(
                "You already have a pending offer for this listing".into(),
            )),
            Err(error) => Err(error.into()),
        }
    }

    pub async fn offers(
        &self,
        user_id: Uuid,
        role: OfferRole,
        paging: Paging,
    ) -> Result<(Vec<Offer>, u64)> {
        let filter = doc! { role.field(): uuid_bson(user_id) };
        let total = self.offers.count_documents(filter.clone()).await?;
        let offers = self
            .offers
            .find(filter)
            .sort(doc! { "created_at": -1, "_id": -1 })
            .skip(paging.skip())
            .limit(paging.limit as i64)
            .await?
            .try_collect()
            .await?;
        Ok((offers, total))
    }

    pub(super) async fn pending_offer_count(&self, seller_id: Uuid) -> Result<u64> {
        let filter = doc! { "seller_id": uuid_bson(seller_id), "status": "pending" };
        Ok(self.offers.count_documents(filter).await?)
    }

    /// Settles a pending offer on behalf of the buyer or the seller.
    pub async fn settle_offer(
        &self,
        id: &str,
        user_id: Uuid,
        role: OfferRole,
        status: OfferStatus,
    ) -> Result<Offer> {
        self.offers
            .find_one_and_update(
                doc! { "_id": parse_id(id)?, role.field(): uuid_bson(user_id), "status": "pending" },
                doc! { "$set": {
                    "status": status.as_str(),
                    "updated_at": Bson::DateTime(bson::DateTime::now()),
                } },
            )
            .return_document(ReturnDocument::After)
            .await?
            .ok_or(AppError::NotFound)
    }

    /// The offer the seller accepted from this buyer, if any.
    pub async fn accepted_offer(
        &self,
        listing_id: ObjectId,
        buyer_id: Uuid,
    ) -> Result<Option<Offer>> {
        Ok(self
            .offers
            .find_one(doc! {
                "listing_id": listing_id,
                "buyer_id": uuid_bson(buyer_id),
                "status": "accepted",
            })
            .sort(doc! { "updated_at": -1 })
            .await?)
    }

    /// Records an online purchase as an accepted offer. Safe to repeat.
    pub async fn record_purchase(
        &self,
        listing: &Listing,
        buyer_id: Uuid,
        amount: i64,
    ) -> Result<()> {
        let listing_id = listing.id.ok_or(AppError::NotFound)?;
        if self.accepted_offer(listing_id, buyer_id).await?.is_some() {
            return Ok(());
        }
        let at = Bson::DateTime(bson::DateTime::now());
        self.offers
            .update_one(
                doc! {
                    "listing_id": listing_id,
                    "buyer_id": uuid_bson(buyer_id),
                    "status": "pending",
                },
                doc! {
                    "$set": { "status": "accepted", "amount": amount, "updated_at": at.clone() },
                    "$setOnInsert": {
                        "seller_id": uuid_bson(listing.seller_id),
                        "currency": listing.currency.as_str(),
                        "created_at": at,
                    },
                },
            )
            .upsert(true)
            .await?;
        Ok(())
    }

    /// Closes whatever is still pending on listings that left the market and
    /// returns those offers, so their buyers can be told.
    pub async fn close_offers(&self, listing_ids: &[ObjectId]) -> Result<Vec<Offer>> {
        let filter = doc! { "listing_id": { "$in": listing_ids }, "status": "pending" };
        let pending: Vec<Offer> = self
            .offers
            .find(filter.clone())
            .await?
            .try_collect()
            .await?;
        if !pending.is_empty() {
            self.offers
                .update_many(
                    filter,
                    doc! { "$set": {
                        "status": "closed",
                        "updated_at": Bson::DateTime(bson::DateTime::now()),
                    } },
                )
                .await?;
        }
        Ok(pending)
    }

    pub async fn erase_offers_of(&self, user_id: Uuid) -> Result<()> {
        let id = uuid_bson(user_id);
        self.offers
            .delete_many(doc! { "$or": [{ "buyer_id": &id }, { "seller_id": &id }] })
            .await?;
        Ok(())
    }
}
