use axum::{extract::State, Json};
use serde_json::{json, Value};

use crate::{error::Result, AppState};

pub async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "service": "listing-service" }))
}

pub async fn ready(State(state): State<AppState>) -> Result<Json<Value>> {
    state.repo.ping().await?;
    Ok(Json(json!({ "status": "ready" })))
}
