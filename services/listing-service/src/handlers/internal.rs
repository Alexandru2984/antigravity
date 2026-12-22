//! Routes for other services. The gateway only forwards public prefixes, so these
//! are unreachable from outside, and still demand the internal token.

use axum::{
    extract::{Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{db::parse_id, error::Result, extract::Internal, models::ListingResponse, AppState};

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
