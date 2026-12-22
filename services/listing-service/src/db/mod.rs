//! MongoDB access. Each submodule extends [`Repo`] with one collection's queries.

mod favorites;
mod listings;
mod offers;
mod reports;
mod saved_searches;

pub use offers::OfferRole;

use bson::{doc, oid::ObjectId, spec::BinarySubtype, Binary, Bson, Document};
use mongodb::{options::IndexOptions, Client, Collection, IndexModel};
use uuid::Uuid;

use crate::{
    error::{AppError, Result},
    models::{Favorite, Listing, Offer, Report, SavedSearch},
};

#[derive(Clone)]
pub struct Repo {
    listings: Collection<Listing>,
    favorites: Collection<Favorite>,
    offers: Collection<Offer>,
    saved_searches: Collection<SavedSearch>,
    reports: Collection<Report>,
}

/// Matches how `uuid::Uuid` is stored by the driver.
fn uuid_bson(uuid: Uuid) -> Bson {
    Bson::Binary(Binary {
        subtype: BinarySubtype::Generic,
        bytes: uuid.as_bytes().to_vec(),
    })
}

/// An id that does not parse cannot exist, so it is a 404 rather than a 500.
pub fn parse_id(id: &str) -> Result<ObjectId> {
    ObjectId::parse_str(id).map_err(|_| AppError::NotFound)
}

fn index(keys: Document) -> IndexModel {
    IndexModel::builder().keys(keys).build()
}

fn unique(keys: Document) -> IndexModel {
    IndexModel::builder()
        .keys(keys)
        .options(IndexOptions::builder().unique(true).build())
        .build()
}

impl Repo {
    pub async fn connect(uri: &str, db_name: &str) -> anyhow::Result<Self> {
        let db = Client::with_uri_str(uri).await?.database(db_name);
        let repo = Self {
            listings: db.collection("listings"),
            favorites: db.collection("favorites"),
            offers: db.collection("offers"),
            saved_searches: db.collection("saved_searches"),
            reports: db.collection("reports"),
        };
        repo.ensure_indexes().await?;
        Ok(repo)
    }

    pub async fn ping(&self) -> Result<()> {
        self.listings.estimated_document_count().await?;
        Ok(())
    }

    async fn ensure_indexes(&self) -> anyhow::Result<()> {
        self.drop_expiry_ttl().await?;

        self.listings
            .create_indexes([
                index(doc! { "category": 1, "status": 1, "created_at": -1 }),
                index(doc! { "seller_id": 1, "status": 1 }),
                index(doc! { "status": 1, "created_at": -1 }),
                index(doc! { "location.county": 1, "status": 1, "created_at": -1 }),
                index(doc! { "location.coordinates": "2dsphere" }),
                IndexModel::builder()
                    .keys(doc! { "title": "text", "description": "text" })
                    .options(
                        IndexOptions::builder()
                            .name("listings_text_idx".to_string())
                            .weights(doc! { "title": 10, "description": 1 })
                            .build(),
                    )
                    .build(),
            ])
            .await?;

        self.favorites
            .create_indexes([
                unique(doc! { "user_id": 1, "listing_id": 1 }),
                index(doc! { "listing_id": 1 }),
            ])
            .await?;

        self.offers
            .create_indexes([
                index(doc! { "seller_id": 1, "created_at": -1 }),
                index(doc! { "buyer_id": 1, "created_at": -1 }),
                // One open offer per buyer and listing, enforced by the database
                // so that parallel requests cannot slip a second one in.
                IndexModel::builder()
                    .keys(doc! { "listing_id": 1, "buyer_id": 1 })
                    .options(
                        IndexOptions::builder()
                            .name("one_pending_offer".to_string())
                            .unique(true)
                            .partial_filter_expression(doc! { "status": "pending" })
                            .build(),
                    )
                    .build(),
            ])
            .await?;

        self.saved_searches
            .create_indexes([
                index(doc! { "user_id": 1 }),
                index(doc! { "filters.category": 1 }),
            ])
            .await?;

        self.reports
            .create_indexes([
                unique(doc! { "listing_id": 1, "reporter_id": 1 }),
                index(doc! { "status": 1, "created_at": 1 }),
            ])
            .await?;
        Ok(())
    }

    /// Earlier versions let MongoDB erase listings the moment they expired, which
    /// made renewing them impossible.
    async fn drop_expiry_ttl(&self) -> anyhow::Result<()> {
        const TTL_INDEX: &str = "expires_at_1";
        let names = self.listings.list_index_names().await.unwrap_or_default();
        if names.iter().any(|name| name == TTL_INDEX) {
            self.listings.drop_index(TTL_INDEX).await?;
        }
        Ok(())
    }
}
