use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde_json::{json, Value};

use crate::{
    error::Result,
    extract::{Caller, ValidJson},
    models::{SavedSearchInput, SavedSearchResponse},
    AppState,
};

pub async fn list(State(state): State<AppState>, caller: Caller) -> Result<Json<Value>> {
    let searches: Vec<SavedSearchResponse> = state
        .repo
        .saved_searches(caller.id)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "data": searches })))
}

pub async fn create(
    State(state): State<AppState>,
    caller: Caller,
    ValidJson(input): ValidJson<SavedSearchInput>,
) -> Result<(StatusCode, Json<SavedSearchResponse>)> {
    let search = state.repo.create_saved_search(caller.id, input).await?;
    Ok((StatusCode::CREATED, Json(search.into())))
}

pub async fn delete(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    state.repo.delete_saved_search(caller.id, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
