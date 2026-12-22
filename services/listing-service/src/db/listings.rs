use bson::{doc, oid::ObjectId, Bson, Document};
use chrono::{Duration, Utc};
use futures::TryStreamExt;
use mongodb::options::ReturnDocument;
use std::collections::HashMap;
use uuid::Uuid;

use super::{parse_id, uuid_bson, Repo};
use crate::{
    error::{AppError, Result},
    models::{
        Listing, ListingImage, ListingInput, ListingQuery, ListingStatus, Paging, PriceGuide,
        PricePoint, SellerStats, Sort,
    },
};

const LIFETIME_DAYS: i64 = 30;
const MAX_ACTIVE_PER_SELLER: u64 = 200;
const PRICE_HISTORY_LENGTH: i32 = 20;

fn images_from_keys(keys: Vec<String>) -> Vec<ListingImage> {
    let prefix =
        std::env::var("IMAGE_PUBLIC_PATH_PREFIX").unwrap_or_else(|_| "/api/v1/images".to_string());
    let prefix = prefix.trim_end_matches('/');

    keys.into_iter()
        .map(|key| {
            // image-service stores three renditions of every upload.
            let id = key.trim_end_matches(".webp");
            ListingImage {
                url: format!("{prefix}/{key}"),
                medium: format!("{prefix}/{id}_md.webp"),
                thumbnail: format!("{prefix}/{id}_sm.webp"),
                key,
            }
        })
        .collect()
}

fn now() -> Bson {
    Bson::DateTime(bson::DateTime::now())
}

/// Listings anybody may see right now.
fn live_filter() -> Document {
    doc! { "status": "active", "expires_at": { "$gt": now() } }
}

fn to_bson<T: serde::Serialize>(value: &T) -> Result<Bson> {
    bson::to_bson(value).map_err(|e| AppError::Internal(e.into()))
}

fn public_filter(query: &ListingQuery) -> Result<Document> {
    let mut filter = match (&query.ids, query.status) {
        (Some(ids), _) => {
            let ids: Vec<ObjectId> = ids
                .split(',')
                .take(100)
                .filter_map(|id| ObjectId::parse_str(id.trim()).ok())
                .collect();
            doc! { "_id": { "$in": ids }, "status": { "$in": ["active", "sold"] } }
        }
        (None, None | Some(ListingStatus::Active)) => live_filter(),
        (None, Some(ListingStatus::Sold)) => doc! { "status": "sold" },
        (None, Some(_)) => return Err(AppError::invalid("status must be active or sold")),
    };

    let mut equals = |field: &str, value: Option<&str>| {
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            filter.insert(field, value);
        }
    };
    equals("category", query.category.as_deref());
    equals("subcategory", query.subcategory.as_deref());
    equals("location.county", query.county.as_deref());
    equals("location.city", query.city.as_deref());
    equals("condition", query.condition.map(|c| c.as_str()));

    if let Some(seller) = query.seller_id {
        filter.insert("seller_id", uuid_bson(seller));
    }

    let mut price = Document::new();
    if let Some(min) = query.min_price {
        price.insert("$gte", min);
    }
    if let Some(max) = query.max_price {
        price.insert("$lte", max);
    }
    // 500 lei and 500 euro are not the same bound, so a price implies a currency.
    let currency = if price.is_empty() {
        query.currency
    } else {
        filter.insert("price", price);
        Some(query.currency.unwrap_or_default())
    };
    if let Some(currency) = currency {
        filter.insert("currency", currency.as_str());
    }

    if let Some(text) = query.q.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
        let text: String = text.chars().take(200).collect();
        filter.insert("$text", doc! { "$search": text });
    }

    if let Some((lat, lng)) = query.lat.zip(query.lng) {
        if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lng) {
            return Err(AppError::invalid("lat or lng is out of range"));
        }
        const EARTH_RADIUS_KM: f64 = 6378.1;
        let radius = query.radius_km.unwrap_or(25.0).clamp(1.0, 500.0) / EARTH_RADIUS_KM;
        filter.insert(
            "location.coordinates",
            doc! { "$geoWithin": { "$centerSphere": [[lng, lat], radius] } },
        );
    }

    Ok(filter)
}

impl Repo {
    pub async fn create_listing(&self, seller_id: Uuid, input: ListingInput) -> Result<Listing> {
        let mut active = live_filter();
        active.insert("seller_id", uuid_bson(seller_id));
        if self.listings.count_documents(active).await? >= MAX_ACTIVE_PER_SELLER {
            return Err(AppError::invalid(
                "You have reached the limit of active listings",
            ));
        }

        let now = Utc::now();
        let mut listing = Listing {
            id: None,
            title: input.title.trim().to_string(),
            description: input.description.trim().to_string(),
            price: input.price,
            currency: input.currency,
            negotiable: input.negotiable,
            condition: input.condition,
            category: input.category,
            subcategory: input.subcategory,
            seller_id,
            images: images_from_keys(input.image_ids),
            location: input.location.into(),
            attributes: input.attributes,
            status: ListingStatus::Active,
            views: 0,
            favorites_count: 0,
            price_history: vec![PricePoint {
                price: input.price,
                currency: input.currency,
                at: now,
            }],
            created_at: now,
            expires_at: now + Duration::days(LIFETIME_DAYS),
            updated_at: now,
        };

        let result = self.listings.insert_one(&listing).await?;
        listing.id = result.inserted_id.as_object_id();
        Ok(listing)
    }

    /// Any listing that has not been deleted. Callers decide who may see it.
    pub async fn find_listing(&self, id: &str) -> Result<Listing> {
        self.listings
            .find_one(doc! { "_id": parse_id(id)?, "status": { "$ne": "deleted" } })
            .await?
            .ok_or(AppError::NotFound)
    }

    /// Looks up several listings at once, deleted ones included, keyed by id.
    pub async fn listings_by_id(
        &self,
        ids: impl IntoIterator<Item = ObjectId>,
    ) -> Result<HashMap<ObjectId, Listing>> {
        let ids: Vec<ObjectId> = ids.into_iter().collect();
        let listings: Vec<Listing> = self
            .listings
            .find(doc! { "_id": { "$in": ids } })
            .await?
            .try_collect()
            .await?;
        Ok(listings
            .into_iter()
            .filter_map(|listing| listing.id.map(|id| (id, listing)))
            .collect())
    }

    pub async fn list_listings(
        &self,
        query: &ListingQuery,
        paging: Paging,
    ) -> Result<(Vec<Listing>, u64)> {
        let sort = match query.sort.unwrap_or_default() {
            Sort::Newest => doc! { "created_at": -1, "_id": -1 },
            Sort::PriceAsc => doc! { "price": 1, "_id": -1 },
            Sort::PriceDesc => doc! { "price": -1, "_id": -1 },
            Sort::Popular => doc! { "views": -1, "_id": -1 },
        };
        self.page_of_listings(public_filter(query)?, sort, paging)
            .await
    }

    pub async fn listings_of_seller(
        &self,
        seller_id: Uuid,
        status: Option<&str>,
        paging: Paging,
    ) -> Result<(Vec<Listing>, u64)> {
        let mut filter = match status {
            None => doc! { "status": { "$ne": "deleted" } },
            Some("active") => live_filter(),
            Some("expired") => doc! { "status": "active", "expires_at": { "$lte": now() } },
            Some("sold") => doc! { "status": "sold" },
            Some(_) => return Err(AppError::invalid("unknown status")),
        };
        filter.insert("seller_id", uuid_bson(seller_id));
        self.page_of_listings(filter, doc! { "created_at": -1, "_id": -1 }, paging)
            .await
    }

    pub async fn listings_of_sellers(
        &self,
        sellers: &[Uuid],
        paging: Paging,
    ) -> Result<(Vec<Listing>, u64)> {
        let sellers: Vec<Bson> = sellers.iter().copied().map(uuid_bson).collect();
        let mut filter = live_filter();
        filter.insert("seller_id", doc! { "$in": sellers });
        self.page_of_listings(filter, doc! { "created_at": -1, "_id": -1 }, paging)
            .await
    }

    pub async fn live_listings(&self, ids: &[ObjectId]) -> Result<Vec<Listing>> {
        let mut filter = live_filter();
        filter.insert("_id", doc! { "$in": ids });
        Ok(self.listings.find(filter).await?.try_collect().await?)
    }

    async fn page_of_listings(
        &self,
        filter: Document,
        sort: Document,
        paging: Paging,
    ) -> Result<(Vec<Listing>, u64)> {
        let find = async {
            self.listings
                .find(filter.clone())
                .sort(sort)
                .skip(paging.skip())
                .limit(paging.limit as i64)
                .await?
                .try_collect()
                .await
        };
        let count = async { self.listings.count_documents(filter.clone()).await };
        Ok(tokio::try_join!(find, count)?)
    }

    /// Live listings from the same category, closest in price first.
    pub async fn similar_listings(&self, listing: &Listing) -> Result<Vec<Listing>> {
        let mut filter = live_filter();
        filter.insert("category", &listing.category);
        filter.insert("_id", doc! { "$ne": listing.id });

        let mut cursor = self
            .listings
            .aggregate([
                doc! { "$match": filter },
                doc! { "$sort": { "created_at": -1 } },
                doc! { "$limit": 200 },
                doc! { "$addFields": {
                    "_other_kind": { "$ne": ["$subcategory", listing.subcategory.clone()] },
                    "_distance": { "$abs": { "$subtract": ["$price", listing.price] } },
                } },
                doc! { "$sort": { "_other_kind": 1, "_distance": 1, "_id": -1 } },
                doc! { "$limit": 8 },
            ])
            .await?;

        let mut similar = Vec::new();
        while let Some(document) = cursor.try_next().await? {
            similar.push(bson::from_document(document).map_err(|e| AppError::Internal(e.into()))?);
        }
        Ok(similar)
    }

    /// What live listings like these are asking for: the quartiles of their
    /// prices, or nothing when there are too few to say.
    pub async fn price_guide(&self, query: &ListingQuery) -> Result<PriceGuide> {
        const ENOUGH: i64 = 5;
        let mut cursor = self
            .listings
            .aggregate([
                doc! { "$match": public_filter(query)? },
                doc! { "$group": {
                    "_id": null,
                    "count": { "$sum": 1_i64 },
                    "quartiles": { "$percentile": {
                        "input": "$price", "p": [0.25, 0.5, 0.75], "method": "approximate",
                    } },
                } },
            ])
            .await?;

        let Some(row) = cursor.try_next().await? else {
            return Ok(PriceGuide::default());
        };
        let count = row.get_i64("count").unwrap_or(0);
        let quartiles: Vec<i64> = row
            .get_array("quartiles")
            .into_iter()
            .flatten()
            .filter_map(|price| price.as_f64().map(|price| price.round() as i64))
            .collect();
        Ok(match quartiles[..] {
            [low, median, high] if count >= ENOUGH => PriceGuide {
                count,
                low: Some(low),
                median: Some(median),
                high: Some(high),
            },
            _ => PriceGuide {
                count,
                ..Default::default()
            },
        })
    }

    pub async fn category_counts(&self) -> Result<HashMap<String, i64>> {
        let mut cursor = self
            .listings
            .aggregate([
                doc! { "$match": live_filter() },
                doc! { "$group": { "_id": "$category", "count": { "$sum": 1_i64 } } },
            ])
            .await?;

        let mut counts = HashMap::new();
        while let Some(row) = cursor.try_next().await? {
            if let (Ok(category), Ok(count)) = (row.get_str("_id"), row.get_i64("count")) {
                counts.insert(category.to_string(), count);
            }
        }
        Ok(counts)
    }

    /// Returns the listing before and after the edit.
    pub async fn update_listing(
        &self,
        id: &str,
        seller_id: Uuid,
        input: ListingInput,
    ) -> Result<(Listing, Listing)> {
        let before = self.find_listing(id).await?;
        if before.seller_id != seller_id {
            return Err(AppError::NotFound);
        }
        if before.status == ListingStatus::Sold {
            return Err(AppError::Conflict("A sold listing cannot be edited".into()));
        }

        let location: crate::models::Location = input.location.into();
        let mut update = doc! { "$set": {
            "title": input.title.trim(),
            "description": input.description.trim(),
            "price": input.price,
            "currency": input.currency.as_str(),
            "negotiable": input.negotiable,
            "category": input.category,
            "images": to_bson(&images_from_keys(input.image_ids))?,
            "location": to_bson(&location)?,
            "attributes": to_bson(&input.attributes)?,
            "updated_at": now(),
        } };
        let mut unset = Document::new();
        let mut optional = |field: &str, value: Option<&str>| match value {
            Some(value) => {
                update
                    .get_document_mut("$set")
                    .unwrap()
                    .insert(field, value);
            }
            None => {
                unset.insert(field, "");
            }
        };
        optional("subcategory", input.subcategory.as_deref());
        optional("condition", input.condition.map(|c| c.as_str()));
        if !unset.is_empty() {
            update.insert("$unset", unset);
        }
        if (before.price, before.currency) != (input.price, input.currency) {
            let point = doc! {
                "price": input.price,
                "currency": input.currency.as_str(),
                "at": now(),
            };
            update.insert(
                "$push",
                doc! { "price_history": { "$each": [point], "$slice": -PRICE_HISTORY_LENGTH } },
            );
        }

        // Guard against a concurrent edit, sale or removal since the read above.
        let after = self
            .listings
            .find_one_and_update(
                doc! {
                    "_id": before.id,
                    "status": "active",
                    "updated_at": Bson::DateTime(before.updated_at.into()),
                },
                update,
            )
            .return_document(ReturnDocument::After)
            .await?
            .ok_or_else(|| AppError::Conflict("The listing changed meanwhile, reload it".into()))?;
        Ok((before, after))
    }

    async fn transition(
        &self,
        id: &str,
        seller_id: Uuid,
        from: Document,
        set: Document,
    ) -> Result<Listing> {
        let mut filter = from;
        filter.insert("_id", parse_id(id)?);
        filter.insert("seller_id", uuid_bson(seller_id));
        self.listings
            .find_one_and_update(filter, doc! { "$set": set })
            .return_document(ReturnDocument::After)
            .await?
            .ok_or(AppError::NotFound)
    }

    pub async fn mark_sold(&self, id: &str, seller_id: Uuid) -> Result<Listing> {
        let set = doc! { "status": "sold", "updated_at": now() };
        self.transition(id, seller_id, doc! { "status": "active" }, set)
            .await
    }

    /// Puts an expired or sold listing back on sale, or extends a live one.
    pub async fn renew_listing(&self, id: &str, seller_id: Uuid) -> Result<Listing> {
        let expires_at = Utc::now() + Duration::days(LIFETIME_DAYS);
        let set = doc! {
            "status": "active",
            "updated_at": now(),
            "expires_at": Bson::DateTime(expires_at.into()),
        };
        let from = doc! { "status": { "$in": ["active", "sold", "expired"] } };
        self.transition(id, seller_id, from, set).await
    }

    /// `seller_id` limits the deletion to the owner; admins pass `None`.
    pub async fn delete_listing(&self, id: &str, seller_id: Option<Uuid>) -> Result<Listing> {
        let mut filter = doc! { "_id": parse_id(id)?, "status": { "$ne": "deleted" } };
        if let Some(seller_id) = seller_id {
            filter.insert("seller_id", uuid_bson(seller_id));
        }
        self.listings
            .find_one_and_update(
                filter,
                doc! { "$set": { "status": "deleted", "updated_at": now() } },
            )
            .await?
            .ok_or(AppError::NotFound)
    }

    /// Counts a visit to a live listing, unless it is from the seller.
    pub async fn count_view(&self, id: &str, viewer: Option<Uuid>) -> Result<()> {
        let mut filter = live_filter();
        filter.insert("_id", parse_id(id)?);
        if let Some(viewer) = viewer {
            filter.insert("seller_id", doc! { "$ne": uuid_bson(viewer) });
        }
        self.listings
            .update_one(filter, doc! { "$inc": { "views": 1_i64 } })
            .await?;
        Ok(())
    }

    pub(super) async fn add_to_favorites_count(&self, id: ObjectId, delta: i64) -> Result<()> {
        self.listings
            .update_one(
                doc! { "_id": id },
                doc! { "$inc": { "favorites_count": delta } },
            )
            .await?;
        Ok(())
    }

    pub async fn seller_stats(&self, seller_id: Uuid) -> Result<SellerStats> {
        let count_if = |condition: Bson| doc! { "$sum": { "$cond": [condition, 1_i64, 0_i64] } };
        let is = |status: &str| doc! { "$eq": ["$status", status] };
        let row = self
            .listings
            .aggregate([
                doc! { "$match": { "seller_id": uuid_bson(seller_id), "status": { "$ne": "deleted" } } },
                doc! { "$group": {
                    "_id": null,
                    "active": count_if(doc! { "$and": [is("active"), { "$gt": ["$expires_at", now()] }] }.into()),
                    "expired": count_if(doc! { "$and": [is("active"), { "$lte": ["$expires_at", now()] }] }.into()),
                    "sold": count_if(is("sold").into()),
                    "views": { "$sum": "$views" },
                    "favorites": { "$sum": "$favorites_count" },
                } },
            ])
            .await?
            .try_next()
            .await?
            .unwrap_or_default();

        // $sum yields an int32 for empty input and an int64 otherwise.
        let number = |field: &str| {
            row.get_i64(field)
                .unwrap_or_else(|_| row.get_i32(field).unwrap_or(0).into())
        };
        Ok(SellerStats {
            active: number("active"),
            sold: number("sold"),
            expired: number("expired"),
            views: number("views"),
            favorites: number("favorites"),
            pending_offers: self.pending_offer_count(seller_id).await?,
        })
    }

    /// Feeds the search index when it is rebuilt from scratch.
    pub async fn export_listings(
        &self,
        after: Option<ObjectId>,
        limit: i64,
    ) -> Result<Vec<Listing>> {
        let mut filter = live_filter();
        if let Some(after) = after {
            filter.insert("_id", doc! { "$gt": after });
        }
        Ok(self
            .listings
            .find(filter)
            .sort(doc! { "_id": 1 })
            .limit(limit)
            .await?
            .try_collect()
            .await?)
    }

    /// Takes a suspended seller's listings off the market. They can be renewed if
    /// the account is reinstated.
    pub async fn expire_listings_of(&self, seller_id: Uuid) -> Result<Vec<ObjectId>> {
        let mut filter = live_filter();
        filter.insert("seller_id", uuid_bson(seller_id));
        let ids = self.listing_ids(filter).await?;
        self.listings
            .update_many(
                doc! { "_id": { "$in": &ids } },
                doc! { "$set": { "expires_at": now(), "updated_at": now() } },
            )
            .await?;
        Ok(ids)
    }

    /// Permanently erases everything a deleted account published.
    pub async fn erase_listings_of(&self, seller_id: Uuid) -> Result<Vec<ObjectId>> {
        let ids = self
            .listing_ids(doc! { "seller_id": uuid_bson(seller_id) })
            .await?;
        self.listings
            .delete_many(doc! { "_id": { "$in": &ids } })
            .await?;
        self.favorites
            .delete_many(doc! { "listing_id": { "$in": &ids } })
            .await?;
        Ok(ids)
    }

    async fn listing_ids(&self, filter: Document) -> Result<Vec<ObjectId>> {
        Ok(self
            .listings
            .clone_with_type::<Document>()
            .find(filter)
            .projection(doc! { "_id": 1 })
            .await?
            .try_filter_map(|row| async move { Ok(row.get_object_id("_id").ok()) })
            .try_collect()
            .await?)
    }
}
