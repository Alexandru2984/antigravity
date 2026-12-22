use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde_json::{json, Value};

use crate::{
    catalog,
    error::{AppError, Result},
    extract::{Caller, MaybeCaller, ValidJson},
    models::{
        Listing, ListingInput, ListingQuery, ListingResponse, Page, PageQuery, Paging, PriceGuide,
        ReportInput, SellerStats,
    },
    AppState,
};

fn respond(listings: Vec<Listing>, total: u64, paging: Paging) -> Json<Page<ListingResponse>> {
    let data = listings.into_iter().map(ListingResponse::from).collect();
    Json(Page::new(data, total, paging))
}

// ── GET /listings ──────────────────────────────────────────────
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ListingQuery>,
) -> Result<Json<Page<ListingResponse>>> {
    let paging = Paging::new(query.page, query.limit);
    let (listings, total) = state.repo.list_listings(&query, paging).await?;
    Ok(respond(listings, total, paging))
}

// ── GET /listings/categories ───────────────────────────────────
pub async fn categories(State(state): State<AppState>) -> Result<Json<Value>> {
    let counts = state.repo.category_counts().await?;
    let data: Vec<Value> = catalog::CATEGORIES
        .iter()
        .map(|category| {
            let mut entry = json!(category);
            entry["count"] = json!(counts.get(category.slug).copied().unwrap_or(0));
            entry
        })
        .collect();
    Ok(Json(
        json!({ "data": data, "total": counts.values().sum::<i64>() }),
    ))
}

// ── POST /listings ─────────────────────────────────────────────
pub async fn create(
    State(state): State<AppState>,
    caller: Caller,
    ValidJson(input): ValidJson<ListingInput>,
) -> Result<(StatusCode, Json<ListingResponse>)> {
    let listing = state.repo.create_listing(caller.id, input).await?;
    state.events.listing("created", &listing);

    let (background, created) = (state.clone(), listing.clone());
    state.tasks.spawn(async move {
        if let Err(error) = notify_saved_searches(&background, &created).await {
            tracing::error!(%error, "saved searches were not notified");
        }
    });

    Ok((StatusCode::CREATED, Json(listing.into())))
}

async fn notify_saved_searches(state: &AppState, listing: &Listing) -> Result<()> {
    let mut notified = std::collections::HashSet::new();
    for search in state.repo.searches_matching(listing).await? {
        // Overlapping searches of one user are worth a single notification.
        if notified.insert(search.user_id) {
            state.events.notify(
                search.user_id,
                "saved_search_match",
                json!({
                    "listing_id": listing.hex_id(),
                    "title": listing.title,
                    "price": listing.price,
                    "currency": listing.currency,
                    "search": search.name,
                }),
            );
        }
    }
    Ok(())
}

// ── GET /listings/:id ──────────────────────────────────────────
pub async fn get_by_id(
    State(state): State<AppState>,
    MaybeCaller(caller): MaybeCaller,
    Path(id): Path<String>,
) -> Result<Json<ListingResponse>> {
    let listing = state.repo.find_listing(&id).await?;

    let is_owner = caller.is_some_and(|caller| caller.id == listing.seller_id);
    if let (true, false, Some(id)) = (listing.is_live(), is_owner, listing.id) {
        let repo = state.repo.clone();
        state.tasks.spawn(async move {
            if let Err(error) = repo.increment_views(id).await {
                tracing::warn!(%error, "view was not counted");
            }
        });
    }

    Ok(Json(listing.into()))
}

// ── GET /listings/:id/similar ──────────────────────────────────
pub async fn similar(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<Value>> {
    let listing = state.repo.find_listing(&id).await?;
    let similar: Vec<ListingResponse> = state
        .repo
        .similar_listings(&listing)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "data": similar })))
}

// ── GET /listings/price-guide ──────────────────────────────────
pub async fn price_guide(
    State(state): State<AppState>,
    Query(query): Query<ListingQuery>,
) -> Result<Json<PriceGuide>> {
    if query.category.is_none() || query.currency.is_none() {
        return Err(AppError::invalid("category and currency are required"));
    }
    let comparable = ListingQuery {
        category: query.category,
        subcategory: query.subcategory,
        condition: query.condition,
        currency: query.currency,
        // What is given away says nothing about prices.
        min_price: Some(1),
        ..Default::default()
    };
    Ok(Json(state.repo.price_guide(&comparable).await?))
}

// ── GET /listings/mine ─────────────────────────────────────────
pub async fn mine(
    State(state): State<AppState>,
    caller: Caller,
    Query(query): Query<PageQuery>,
) -> Result<Json<Page<ListingResponse>>> {
    let paging = Paging::new(query.page, query.limit);
    let (listings, total) = state
        .repo
        .listings_of_seller(caller.id, query.status.as_deref(), paging)
        .await?;
    Ok(respond(listings, total, paging))
}

// ── GET /listings/mine/stats ───────────────────────────────────
pub async fn stats(State(state): State<AppState>, caller: Caller) -> Result<Json<SellerStats>> {
    Ok(Json(state.repo.seller_stats(caller.id).await?))
}

// ── PUT /listings/:id ──────────────────────────────────────────
pub async fn update(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
    ValidJson(input): ValidJson<ListingInput>,
) -> Result<Json<ListingResponse>> {
    let (before, after) = state.repo.update_listing(&id, caller.id, input).await?;
    state.events.listing("updated", &after);

    if after.currency == before.currency && after.price < before.price && after.is_live() {
        let (background, listing) = (state.clone(), after.clone());
        state.tasks.spawn(async move {
            if let Err(error) = notify_price_drop(&background, &listing, before.price).await {
                tracing::error!(%error, "price drop was not announced");
            }
        });
    }

    Ok(Json(after.into()))
}

async fn notify_price_drop(state: &AppState, listing: &Listing, old_price: i64) -> Result<()> {
    let Some(id) = listing.id else { return Ok(()) };
    for user_id in state.repo.users_who_favorited(id).await? {
        state.events.notify(
            user_id,
            "price_drop",
            json!({
                "listing_id": listing.hex_id(),
                "title": listing.title,
                "old_price": old_price,
                "price": listing.price,
                "currency": listing.currency,
            }),
        );
    }
    Ok(())
}

// ── DELETE /listings/:id ───────────────────────────────────────
pub async fn delete(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let owner = (!caller.is_admin).then_some(caller.id);
    let listing = state.repo.delete_listing(&id, owner).await?;
    state.events.listing_deleted(&id, listing.seller_id);
    close_offers(&state, &listing).await?;

    if listing.seller_id != caller.id {
        notify_removed(&state, &listing);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub fn notify_removed(state: &AppState, listing: &Listing) {
    state.events.notify(
        listing.seller_id,
        "listing_removed",
        json!({ "listing_id": listing.hex_id(), "title": listing.title }),
    );
}

/// Tells buyers with a pending offer that the listing is no longer available.
pub async fn close_offers(state: &AppState, listing: &Listing) -> Result<()> {
    let Some(id) = listing.id else { return Ok(()) };
    for offer in state.repo.close_offers(&[id]).await? {
        state.events.notify(
            offer.buyer_id,
            "offer_closed",
            json!({ "listing_id": listing.hex_id(), "title": listing.title }),
        );
    }
    Ok(())
}

// ── POST /listings/:id/mark-sold ───────────────────────────────
pub async fn mark_sold(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<Json<ListingResponse>> {
    let listing = state.repo.mark_sold(&id, caller.id).await?;
    state.events.listing("sold", &listing);
    close_offers(&state, &listing).await?;
    Ok(Json(listing.into()))
}

// ── POST /listings/:id/renew ───────────────────────────────────
pub async fn renew(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> Result<Json<ListingResponse>> {
    let listing = state.repo.renew_listing(&id, caller.id).await?;
    state.events.listing("updated", &listing);
    Ok(Json(listing.into()))
}

// ── POST /listings/:id/report ──────────────────────────────────
pub async fn report(
    State(state): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
    ValidJson(input): ValidJson<ReportInput>,
) -> Result<StatusCode> {
    let listing = state.repo.find_listing(&id).await?;
    if listing.seller_id == caller.id {
        return Err(AppError::invalid("You cannot report your own listing"));
    }
    let listing_id = listing.id.ok_or(AppError::NotFound)?;
    state
        .repo
        .create_report(listing_id, caller.id, input)
        .await?;
    Ok(StatusCode::ACCEPTED)
}
