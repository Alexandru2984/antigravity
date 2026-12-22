//! Routes for other services. The gateway only forwards public prefixes, so these
//! are unreachable from outside, and still demand the internal token.

use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use uuid::Uuid;

use crate::{
    db::parse_id,
    error::{AppError, Result},
    extract::Internal,
    models::{ListingResponse, Page, Paging},
    AppState,
};

#[derive(Deserialize)]
pub struct ExportQuery {
    after: Option<String>,
    limit: Option<i64>,
}

// ── GET /internal/listings?after=<id> ──────────────────────────
pub async fn export(
    State(state): State<AppState>,
    _internal: Internal,
    Query(query): Query<ExportQuery>,
) -> Result<Json<Value>> {
    let after = query.after.as_deref().map(parse_id).transpose()?;
    let limit = query.limit.unwrap_or(500).clamp(1, 1000);
    let listings: Vec<ListingResponse> = state
        .repo
        .export_listings(after, limit)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    let next = (listings.len() as i64 == limit)
        .then(|| listings.last().map(|listing| listing.id.clone()))
        .flatten();
    Ok(Json(json!({ "data": listings, "next": next })))
}

#[derive(Deserialize)]
pub struct DealQuery {
    buyer: Uuid,
}

// ── GET /internal/listings/:id/deal?buyer=<uuid> ───────────────
/// What this buyer would pay, and whether the seller has agreed to sell to them.
/// Payments must charge this amount and reviews need the agreement.
pub async fn deal(
    State(state): State<AppState>,
    _internal: Internal,
    Path(id): Path<String>,
    Query(DealQuery { buyer }): Query<DealQuery>,
) -> Result<Json<Value>> {
    let listing = state.repo.find_listing(&id).await?;
    let listing_id = listing.id.ok_or(AppError::NotFound)?;
    let agreed = state.repo.accepted_offer(listing_id, buyer).await?;
    // An offer accepted in another currency no longer describes this listing.
    let amount = agreed
        .as_ref()
        .filter(|offer| offer.currency == listing.currency)
        .map_or(listing.price, |offer| offer.amount);
    Ok(Json(json!({
        "listing_id": id,
        "seller_id": listing.seller_id,
        "title": listing.title,
        "amount": amount,
        "currency": listing.currency,
        "available": listing.is_live(),
        "agreed": agreed.is_some(),
    })))
}

#[derive(Deserialize)]
pub struct SellersQuery {
    seller_ids: Vec<Uuid>,
    page: Option<u64>,
    limit: Option<u64>,
}

// ── POST /internal/listings/by-sellers ─────────────────────────
pub async fn by_sellers(
    State(state): State<AppState>,
    _internal: Internal,
    Json(query): Json<SellersQuery>,
) -> Result<Json<Page<ListingResponse>>> {
    let paging = Paging::new(query.page, query.limit);
    let (listings, total) = state
        .repo
        .listings_of_sellers(&query.seller_ids, paging)
        .await?;
    let data = listings.into_iter().map(Into::into).collect();
    Ok(Json(Page::new(data, total, paging)))
}

#[derive(Deserialize)]
pub struct IdsQuery {
    ids: Vec<String>,
}

// ── POST /internal/listings/by-ids ─────────────────────────────
/// The listings that are still for sale, in the order in which they were asked for.
pub async fn by_ids(
    State(state): State<AppState>,
    _internal: Internal,
    Json(IdsQuery { ids }): Json<IdsQuery>,
) -> Result<Json<Value>> {
    let ids = ids
        .iter()
        .take(200)
        .map(|id| parse_id(id))
        .collect::<Result<Vec<_>>>()?;
    let mut listings = state.repo.live_listings(&ids).await?;
    listings.sort_by_key(|listing| ids.iter().position(|id| Some(*id) == listing.id));
    let data: Vec<ListingResponse> = listings.into_iter().map(Into::into).collect();
    Ok(Json(json!({ "data": data })))
}
