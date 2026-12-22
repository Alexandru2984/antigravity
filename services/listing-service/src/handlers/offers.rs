use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde_json::json;
use uuid::Uuid;

use crate::{
    db::OfferRole,
    error::{AppError, Result},
    extract::{Caller, ValidJson},
    models::{Offer, OfferInput, OfferResponse, OfferStatus, Page, PageQuery, Paging},
    AppState,
};

fn notify(state: &AppState, recipient: Uuid, kind: &str, offer: &Offer, title: Option<&str>) {
    state.events.notify(
        recipient,
        kind,
        json!({
            "offer_id": offer.id.map(|id| id.to_hex()),
            "listing_id": offer.listing_id.to_hex(),
            "title": title,
            "amount": offer.amount,
            "currency": offer.currency,
        }),
    );
}

// ── POST /offers ───────────────────────────────────────────────
pub async fn create(
    State(state): State<AppState>,
    caller: Caller,
    ValidJson(input): ValidJson<OfferInput>,
) -> Result<(StatusCode, Json<OfferResponse>)> {
    let listing = state.repo.find_listing(&input.listing_id).await?;
    if !listing.is_live() {
        return Err(AppError::Conflict(
            "The listing is no longer available".into(),
        ));
    }
    if listing.seller_id == caller.id {
        return Err(AppError::invalid(
            "You cannot make an offer on your own listing",
        ));
    }
    if !listing.negotiable {
        return Err(AppError::invalid("The seller does not accept offers"));
    }
    if input.amount > listing.price {
        return Err(AppError::invalid("The offer exceeds the asking price"));
    }

    let offer = state
        .repo
        .create_offer(&listing, caller.id, input.amount, input.message)
        .await?;
    notify(
        &state,
        offer.seller_id,
        "offer_received",
        &offer,
        Some(&listing.title),
    );
    Ok((
        StatusCode::CREATED,
        Json(OfferResponse::new(offer, Some(&listing))),
    ))
}

// ── GET /offers?role=buyer|seller ──────────────────────────────
pub async fn list(
    State(state): State<AppState>,
    caller: Caller,
    Query(query): Query<PageQuery>,
) -> Result<Json<Page<OfferResponse>>> {
    let role = match query.role.as_deref() {
        Some("seller") => OfferRole::Seller,
        None | Some("buyer") => OfferRole::Buyer,
        Some(_) => return Err(AppError::invalid("role must be buyer or seller")),
    };
    let paging = Paging::new(query.page, query.limit);
    let (offers, total) = state.repo.offers(caller.id, role, paging).await?;
    let listings = state
        .repo
        .listings_by_id(offers.iter().map(|offer| offer.listing_id))
        .await?;
    let data = offers
        .into_iter()
        .map(|offer| {
            let listing = listings.get(&offer.listing_id);
            OfferResponse::new(offer, listing)
        })
        .collect();
    Ok(Json(Page::new(data, total, paging)))
}

// ── POST /offers/:id/{accept,reject,withdraw} ──────────────────
pub async fn settle(
    State(state): State<AppState>,
    caller: Caller,
    Path((id, action)): Path<(String, String)>,
) -> Result<Json<OfferResponse>> {
    let (role, status, kind) = match action.as_str() {
        "accept" => (OfferRole::Seller, OfferStatus::Accepted, "offer_accepted"),
        "reject" => (OfferRole::Seller, OfferStatus::Rejected, "offer_rejected"),
        "withdraw" => (OfferRole::Buyer, OfferStatus::Withdrawn, "offer_withdrawn"),
        _ => return Err(AppError::NotFound),
    };
    let offer = state
        .repo
        .settle_offer(&id, caller.id, role, status)
        .await?;
    let listings = state.repo.listings_by_id([offer.listing_id]).await?;
    let listing = listings.get(&offer.listing_id);

    let recipient = match role {
        OfferRole::Seller => offer.buyer_id,
        OfferRole::Buyer => offer.seller_id,
    };
    notify(
        &state,
        recipient,
        kind,
        &offer,
        listing.map(|l| l.title.as_str()),
    );
    Ok(Json(OfferResponse::new(offer, listing)))
}
