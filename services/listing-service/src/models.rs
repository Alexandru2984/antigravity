use bson::{oid::ObjectId, serde_helpers::chrono_datetime_as_bson_datetime};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::borrow::Cow;
use uuid::Uuid;
use validator::{Validate, ValidationError};

use crate::catalog;

/// 100 million, in the smallest currency unit.
pub const MAX_PRICE: i64 = 10_000_000_000;
const MAX_ATTRIBUTES: usize = 20;

// ── Value types ───────────────────────────────────────────────
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum Currency {
    #[default]
    #[serde(rename = "RON")]
    Ron,
    #[serde(rename = "EUR")]
    Eur,
    #[serde(rename = "USD")]
    Usd,
}

impl Currency {
    pub fn as_str(self) -> &'static str {
        match self {
            Currency::Ron => "RON",
            Currency::Eur => "EUR",
            Currency::Usd => "USD",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Condition {
    New,
    Used,
    Refurbished,
    Damaged,
}

impl Condition {
    pub fn as_str(self) -> &'static str {
        match self {
            Condition::New => "new",
            Condition::Used => "used",
            Condition::Refurbished => "refurbished",
            Condition::Damaged => "damaged",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ListingStatus {
    Draft,
    #[default]
    Active,
    Sold,
    Expired,
    Deleted,
}

// ── Listing document (MongoDB) ────────────────────────────────
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeoPoint {
    #[serde(rename = "type")]
    pub kind: Cow<'static, str>,
    /// Longitude first, as GeoJSON demands.
    pub coordinates: [f64; 2],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Location {
    pub city: String,
    pub county: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coordinates: Option<GeoPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListingImage {
    pub url: String,
    pub key: String,
    pub thumbnail: String,
    pub medium: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PricePoint {
    pub price: i64,
    pub currency: Currency,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Listing {
    #[serde(rename = "_id", skip_serializing_if = "Option::is_none")]
    pub id: Option<ObjectId>,
    pub title: String,
    pub description: String,
    /// In the smallest unit of `currency` (bani, cents).
    pub price: i64,
    pub currency: Currency,
    #[serde(default)]
    pub negotiable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    pub category: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subcategory: Option<String>,
    pub seller_id: Uuid,
    pub images: Vec<ListingImage>,
    pub location: Location,
    #[serde(default)]
    pub attributes: Map<String, Value>,
    pub status: ListingStatus,
    pub views: i64,
    #[serde(default)]
    pub favorites_count: i64,
    #[serde(default)]
    pub price_history: Vec<PricePoint>,
    // Persist as native BSON dates (not RFC3339 strings) so the MongoDB schema
    // validator (bsonType: date) and date-range queries work correctly.
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub created_at: DateTime<Utc>,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub expires_at: DateTime<Utc>,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub updated_at: DateTime<Utc>,
}

impl Listing {
    pub fn hex_id(&self) -> String {
        self.id.map(|id| id.to_hex()).unwrap_or_default()
    }

    /// Expiry is a property of time, not something a job has to write down.
    pub fn effective_status(&self) -> ListingStatus {
        if self.status == ListingStatus::Active && self.expires_at <= Utc::now() {
            ListingStatus::Expired
        } else {
            self.status
        }
    }

    pub fn is_live(&self) -> bool {
        self.effective_status() == ListingStatus::Active
    }
}

// ── Create / update request ───────────────────────────────────
#[derive(Debug, Clone, Deserialize, Validate)]
#[validate(schema(function = "validate_category"))]
pub struct ListingInput {
    #[validate(length(min = 5, max = 120), custom(function = "validate_text"))]
    pub title: String,
    #[validate(length(max = 5000), custom(function = "validate_text"))]
    #[serde(default)]
    pub description: String,
    #[validate(range(min = 0, max = MAX_PRICE))]
    pub price: i64,
    #[serde(default)]
    pub currency: Currency,
    #[serde(default)]
    pub negotiable: bool,
    pub condition: Option<Condition>,
    pub category: String,
    pub subcategory: Option<String>,
    #[validate(nested)]
    pub location: LocationInput,
    #[validate(length(max = 12), custom(function = "validate_image_keys"))]
    #[serde(default)]
    pub image_ids: Vec<String>,
    #[validate(custom(function = "validate_attributes"))]
    #[serde(default)]
    pub attributes: Map<String, Value>,
}

#[derive(Debug, Clone, Deserialize, Validate)]
#[validate(schema(function = "validate_coordinates"))]
pub struct LocationInput {
    #[validate(length(min = 1, max = 80), custom(function = "validate_text"))]
    pub city: String,
    #[validate(length(min = 1, max = 80), custom(function = "validate_text"))]
    pub county: String,
    #[validate(range(min = -90.0, max = 90.0))]
    pub lat: Option<f64>,
    #[validate(range(min = -180.0, max = 180.0))]
    pub lng: Option<f64>,
}

impl From<LocationInput> for Location {
    fn from(input: LocationInput) -> Self {
        // Two decimals is roughly a kilometre: enough for "near me", not enough
        // to find somebody's front door.
        let coarse = |value: f64| (value * 100.0).round() / 100.0;
        Location {
            city: input.city.trim().to_string(),
            county: input.county.trim().to_string(),
            coordinates: input.lat.zip(input.lng).map(|(lat, lng)| GeoPoint {
                kind: Cow::Borrowed("Point"),
                coordinates: [coarse(lng), coarse(lat)],
            }),
        }
    }
}

fn error(code: &'static str, message: &'static str) -> ValidationError {
    ValidationError::new(code).with_message(Cow::Borrowed(message))
}

fn validate_text(text: &str) -> Result<(), ValidationError> {
    if text
        .chars()
        .any(|c| c.is_control() && c != '\n' && c != '\t' && c != '\r')
    {
        return Err(error(
            "control_characters",
            "must not contain control characters",
        ));
    }
    if !text.is_empty() && text.trim().is_empty() {
        return Err(error("blank", "must not be blank"));
    }
    Ok(())
}

fn validate_category(input: &ListingInput) -> Result<(), ValidationError> {
    if catalog::is_valid(&input.category, input.subcategory.as_deref()) {
        Ok(())
    } else {
        Err(error("category", "unknown category or subcategory"))
    }
}

fn validate_coordinates(input: &LocationInput) -> Result<(), ValidationError> {
    if input.lat.is_some() == input.lng.is_some() {
        Ok(())
    } else {
        Err(error("coordinates", "lat and lng must be given together"))
    }
}

/// image-service names objects `<uuid>.webp`; nothing else may be referenced, or
/// listings could embed tracking pixels hosted elsewhere.
fn validate_image_keys(keys: &[String]) -> Result<(), ValidationError> {
    let valid = |key: &String| {
        key.strip_suffix(".webp")
            .is_some_and(|id| id.len() == 36 && Uuid::parse_str(id).is_ok())
    };
    if keys.iter().all(valid) {
        Ok(())
    } else {
        Err(error(
            "image_ids",
            "must be keys returned by the image upload",
        ))
    }
}

fn validate_attributes(attributes: &Map<String, Value>) -> Result<(), ValidationError> {
    let valid_key = |key: &String| {
        (1..=40).contains(&key.len())
            && key
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
    };
    let valid_value = |value: &Value| match value {
        Value::Bool(_) => true,
        Value::Number(number) => number.as_f64().is_some_and(|n| n.abs() < 1e12),
        Value::String(text) => text.chars().count() <= 200 && validate_text(text).is_ok(),
        _ => false,
    };
    if attributes.len() <= MAX_ATTRIBUTES
        && attributes
            .iter()
            .all(|(k, v)| valid_key(k) && valid_value(v))
    {
        Ok(())
    } else {
        Err(error("attributes", "must be at most 20 short, flat values"))
    }
}

// ── Query params ──────────────────────────────────────────────
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Sort {
    #[default]
    Newest,
    PriceAsc,
    PriceDesc,
    Popular,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListingQuery {
    pub page: Option<u64>,
    pub limit: Option<u64>,
    pub q: Option<String>,
    pub category: Option<String>,
    pub subcategory: Option<String>,
    pub condition: Option<Condition>,
    pub currency: Option<Currency>,
    pub min_price: Option<i64>,
    pub max_price: Option<i64>,
    pub county: Option<String>,
    pub city: Option<String>,
    pub seller_id: Option<Uuid>,
    pub status: Option<ListingStatus>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub radius_km: Option<f64>,
    /// Comma-separated ids, for refreshing a known set of listings.
    pub ids: Option<String>,
    pub sort: Option<Sort>,
}

#[derive(Debug, Default, Serialize)]
pub struct PriceGuide {
    pub count: i64,
    pub low: Option<i64>,
    pub median: Option<i64>,
    pub high: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
pub struct Paging {
    pub page: u64,
    pub limit: u64,
}

impl Paging {
    pub fn new(page: Option<u64>, limit: Option<u64>) -> Self {
        Self {
            page: page.unwrap_or(1).clamp(1, 1000),
            limit: limit.unwrap_or(24).clamp(1, 100),
        }
    }

    pub fn skip(self) -> u64 {
        (self.page - 1) * self.limit
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct PageQuery {
    pub page: Option<u64>,
    pub limit: Option<u64>,
    pub status: Option<String>,
    pub role: Option<String>,
}

// ── API response ──────────────────────────────────────────────
#[derive(Debug, Serialize)]
pub struct Page<T> {
    pub data: Vec<T>,
    pub total: u64,
    pub page: u64,
    pub limit: u64,
    pub has_next: bool,
}

impl<T> Page<T> {
    pub fn new(data: Vec<T>, total: u64, paging: Paging) -> Self {
        Self {
            has_next: paging.page * paging.limit < total,
            data,
            total,
            page: paging.page,
            limit: paging.limit,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct LocationResponse {
    pub city: String,
    pub county: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lng: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct PricePointResponse {
    pub price: i64,
    pub currency: Currency,
    pub at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct ListingResponse {
    pub id: String,
    pub title: String,
    pub description: String,
    pub price: i64,
    pub currency: Currency,
    pub negotiable: bool,
    pub condition: Option<Condition>,
    pub category: String,
    pub subcategory: Option<String>,
    pub seller_id: Uuid,
    pub images: Vec<ListingImage>,
    pub location: LocationResponse,
    pub attributes: Map<String, Value>,
    pub status: ListingStatus,
    pub views: i64,
    pub favorites_count: i64,
    pub price_history: Vec<PricePointResponse>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
}

impl From<Listing> for ListingResponse {
    fn from(l: Listing) -> Self {
        let status = l.effective_status();
        let point = l.location.coordinates.map(|point| point.coordinates);
        Self {
            id: l.id.map(|id| id.to_hex()).unwrap_or_default(),
            title: l.title,
            description: l.description,
            price: l.price,
            currency: l.currency,
            negotiable: l.negotiable,
            condition: l.condition,
            category: l.category,
            subcategory: l.subcategory,
            seller_id: l.seller_id,
            images: l.images,
            location: LocationResponse {
                city: l.location.city,
                county: l.location.county,
                lat: point.map(|p| p[1]),
                lng: point.map(|p| p[0]),
            },
            attributes: l.attributes,
            status,
            views: l.views,
            favorites_count: l.favorites_count,
            price_history: l
                .price_history
                .into_iter()
                .map(|p| PricePointResponse {
                    price: p.price,
                    currency: p.currency,
                    at: p.at,
                })
                .collect(),
            created_at: l.created_at,
            updated_at: l.updated_at,
            expires_at: l.expires_at,
        }
    }
}

/// Just enough of a listing to render a row about something else.
#[derive(Debug, Serialize)]
pub struct ListingSummary {
    pub id: String,
    pub title: String,
    pub price: i64,
    pub currency: Currency,
    pub thumbnail: Option<String>,
    pub status: ListingStatus,
}

impl From<&Listing> for ListingSummary {
    fn from(l: &Listing) -> Self {
        Self {
            id: l.hex_id(),
            title: l.title.clone(),
            price: l.price,
            currency: l.currency,
            thumbnail: l.images.first().map(|image| image.thumbnail.clone()),
            status: l.effective_status(),
        }
    }
}

// ── Favorites ─────────────────────────────────────────────────
#[derive(Debug, Serialize, Deserialize)]
pub struct Favorite {
    pub user_id: Uuid,
    pub listing_id: ObjectId,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub created_at: DateTime<Utc>,
}

// ── Offers ────────────────────────────────────────────────────
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OfferStatus {
    Pending,
    Accepted,
    Rejected,
    Withdrawn,
    /// The listing was sold or removed before the seller answered.
    Closed,
}

impl OfferStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            OfferStatus::Pending => "pending",
            OfferStatus::Accepted => "accepted",
            OfferStatus::Rejected => "rejected",
            OfferStatus::Withdrawn => "withdrawn",
            OfferStatus::Closed => "closed",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Offer {
    #[serde(rename = "_id", skip_serializing_if = "Option::is_none")]
    pub id: Option<ObjectId>,
    pub listing_id: ObjectId,
    pub seller_id: Uuid,
    pub buyer_id: Uuid,
    pub amount: i64,
    pub currency: Currency,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    pub status: OfferStatus,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub created_at: DateTime<Utc>,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct OfferInput {
    pub listing_id: String,
    #[validate(range(min = 1, max = MAX_PRICE))]
    pub amount: i64,
    #[validate(length(max = 500), custom(function = "validate_text"))]
    pub message: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct OfferResponse {
    pub id: String,
    pub listing_id: String,
    pub listing: Option<ListingSummary>,
    pub seller_id: Uuid,
    pub buyer_id: Uuid,
    pub amount: i64,
    pub currency: Currency,
    pub message: Option<String>,
    pub status: OfferStatus,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl OfferResponse {
    pub fn new(offer: Offer, listing: Option<&Listing>) -> Self {
        Self {
            id: offer.id.map(|id| id.to_hex()).unwrap_or_default(),
            listing_id: offer.listing_id.to_hex(),
            listing: listing.map(ListingSummary::from),
            seller_id: offer.seller_id,
            buyer_id: offer.buyer_id,
            amount: offer.amount,
            currency: offer.currency,
            message: offer.message,
            status: offer.status,
            created_at: offer.created_at,
            updated_at: offer.updated_at,
        }
    }
}

// ── Saved searches ────────────────────────────────────────────
#[derive(Debug, Clone, Default, Serialize, Deserialize, Validate)]
pub struct SearchFilters {
    #[validate(length(max = 100), custom(function = "validate_text"))]
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub subcategory: Option<String>,
    #[serde(default)]
    pub condition: Option<Condition>,
    #[serde(default)]
    pub currency: Option<Currency>,
    #[validate(range(min = 0, max = MAX_PRICE))]
    #[serde(default)]
    pub min_price: Option<i64>,
    #[validate(range(min = 0, max = MAX_PRICE))]
    #[serde(default)]
    pub max_price: Option<i64>,
    #[validate(length(max = 80))]
    #[serde(default)]
    pub county: Option<String>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct SavedSearchInput {
    #[validate(length(min = 1, max = 80), custom(function = "validate_text"))]
    pub name: String,
    #[validate(nested)]
    pub filters: SearchFilters,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedSearch {
    #[serde(rename = "_id", skip_serializing_if = "Option::is_none")]
    pub id: Option<ObjectId>,
    pub user_id: Uuid,
    pub name: String,
    pub filters: SearchFilters,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct SavedSearchResponse {
    pub id: String,
    pub name: String,
    pub filters: SearchFilters,
    pub created_at: DateTime<Utc>,
}

impl From<SavedSearch> for SavedSearchResponse {
    fn from(s: SavedSearch) -> Self {
        Self {
            id: s.id.map(|id| id.to_hex()).unwrap_or_default(),
            name: s.name,
            filters: s.filters,
            created_at: s.created_at,
        }
    }
}

// ── Reports & moderation ──────────────────────────────────────
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReportReason {
    Scam,
    Prohibited,
    Duplicate,
    WrongCategory,
    Offensive,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReportStatus {
    Open,
    Dismissed,
    Removed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Report {
    #[serde(rename = "_id", skip_serializing_if = "Option::is_none")]
    pub id: Option<ObjectId>,
    pub listing_id: ObjectId,
    pub reporter_id: Uuid,
    pub reason: ReportReason,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    pub status: ReportStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_by: Option<Uuid>,
    #[serde(with = "chrono_datetime_as_bson_datetime")]
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ReportInput {
    pub reason: ReportReason,
    #[validate(length(max = 1000), custom(function = "validate_text"))]
    pub details: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ModerationAction {
    Dismiss,
    Remove,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ModerationInput {
    pub action: ModerationAction,
}

#[derive(Debug, Serialize)]
pub struct ReportResponse {
    pub id: String,
    pub listing_id: String,
    pub listing: Option<ListingSummary>,
    pub reporter_id: Uuid,
    pub reason: ReportReason,
    pub details: Option<String>,
    pub status: ReportStatus,
    pub created_at: DateTime<Utc>,
}

impl ReportResponse {
    pub fn new(report: Report, listing: Option<&Listing>) -> Self {
        Self {
            id: report.id.map(|id| id.to_hex()).unwrap_or_default(),
            listing_id: report.listing_id.to_hex(),
            listing: listing.map(ListingSummary::from),
            reporter_id: report.reporter_id,
            reason: report.reason,
            details: report.details,
            status: report.status,
            created_at: report.created_at,
        }
    }
}

// ── Seller dashboard ──────────────────────────────────────────
#[derive(Debug, Default, Serialize)]
pub struct SellerStats {
    pub active: i64,
    pub sold: i64,
    pub expired: i64,
    pub views: i64,
    pub favorites: i64,
    pub pending_offers: u64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn input(patch: Value) -> Result<(), String> {
        let mut body = json!({
            "title": "Bicicletă de oraș",
            "price": 45_000,
            "category": "sport",
            "location": { "city": "Cluj-Napoca", "county": "Cluj" }
        });
        for (key, value) in patch.as_object().unwrap() {
            body[key] = value.clone();
        }
        serde_json::from_value::<ListingInput>(body)
            .map_err(|e| e.to_string())?
            .validate()
            .map_err(|e| e.to_string())
    }

    #[test]
    fn accepts_a_minimal_listing() {
        assert_eq!(input(json!({})), Ok(()));
    }

    #[test]
    fn rejects_bad_input() {
        for patch in [
            json!({ "title": "abc" }),
            json!({ "title": "        " }),
            json!({ "title": "Bicicletă\u{0} de oraș" }),
            json!({ "price": -1 }),
            json!({ "price": MAX_PRICE + 1 }),
            json!({ "currency": "BTC" }),
            json!({ "category": "drugs" }),
            json!({ "subcategory": "telefoane" }),
            json!({ "location": { "city": "", "county": "Cluj" } }),
            json!({ "location": { "city": "Cluj", "county": "Cluj", "lat": 91.0, "lng": 0.0 } }),
            json!({ "location": { "city": "Cluj", "county": "Cluj", "lat": 46.0 } }),
            json!({ "attributes": { "nested": { "a": 1 } } }),
            json!({ "attributes": { "$where": "1" } }),
            json!({ "image_ids": vec!["6f9619ff-8b86-4d01-b42d-00cf4fc964ff.webp"; 13] }),
        ] {
            assert!(input(patch.clone()).is_err(), "accepted {patch}");
        }
    }

    #[test]
    fn only_uploaded_image_keys_are_accepted() {
        assert!(
            input(json!({ "image_ids": ["6f9619ff-8b86-4d01-b42d-00cf4fc964ff.webp"] })).is_ok()
        );
        for key in [
            "https://tracker.example/pixel.gif",
            "../private/x.webp",
            "6f9619ff8b864d01b42d00cf4fc964ff.webp",
            "",
        ] {
            assert!(
                input(json!({ "image_ids": [key] })).is_err(),
                "accepted {key}"
            );
        }
    }

    #[test]
    fn coordinates_are_blurred() {
        let location = Location::from(LocationInput {
            city: "Cluj-Napoca".into(),
            county: "Cluj".into(),
            lat: Some(46.770439),
            lng: Some(23.591423),
        });
        assert_eq!(location.coordinates.unwrap().coordinates, [23.59, 46.77]);
    }

    #[test]
    fn paging_is_always_bounded() {
        let paging = Paging::new(Some(u64::MAX), Some(0));
        assert_eq!((paging.page, paging.limit), (1000, 1));
        assert_eq!(Paging::new(Some(0), Some(9999)).limit, 100);
    }
}
