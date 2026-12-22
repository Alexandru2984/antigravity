use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde_json::{json, Value};

use crate::{
    db::parse_id,
    error::{AppError, Result},
    extract::Caller,
    models::{ListingResponse, Page, PageQuery, Paging},
    AppState,
};

// ── GET /listings/favorites ────────────────────────────────────
pub async fn list(
    State(state): State<AppState>,
    caller: Caller,
    Query(query): Query<PageQuery>,
) -> Result<Json<Page<ListingResponse>>> {
    let paging = Paging::new(query.page, query.limit);
    let (listings, total) = state.repo.favorites(caller.id, paging).await?;
    let data = listings.into_iter().map(Into::into).collect();
    Ok(Json(Page::new(data, total, paging)))
}

// ── GET /listings/favorites/ids ────────────────────────────────
pub async fn ids(State(state): State<AppState>, caller: Caller) -> Result<Json<Value>> {
    let ids: Vec<String> = state
        .repo
        .favorite_ids(caller.id)
        .await?
        .into_iter()
        .map(|id| id.to_hex())
        .collect();
    Ok(Json(json!({ "data": ids })))
}

// ── PUT /listings/:id/favorite ─────────────────────────────────
pub async fn add(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let listing = state.repo.find_listing(&id).await?;
    if listing.seller_id == caller.id {
        return Err(AppError::invalid("You cannot favorite your own listing"));
    }
    let listing_id = listing.id.ok_or(AppError::NotFound)?;
    state.repo.add_favorite(caller.id, listing_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ── DELETE /listings/:id/favorite ──────────────────────────────
pub async fn remove(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    state
        .repo
        .remove_favorite(caller.id, parse_id(&id)?)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
