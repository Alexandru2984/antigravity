use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};

use super::listings::{close_offers, notify_removed};
use crate::{
    error::{AppError, Result},
    extract::{Admin, ValidJson},
    models::{ModerationAction, ModerationInput, Page, PageQuery, Paging, ReportResponse},
    AppState,
};

// ── GET /moderation/reports ────────────────────────────────────
pub async fn reports(
    State(state): State<AppState>,
    _admin: Admin,
    Query(query): Query<PageQuery>,
) -> Result<Json<Page<ReportResponse>>> {
    let paging = Paging::new(query.page, query.limit);
    let (reports, total) = state.repo.open_reports(paging).await?;
    let listings = state
        .repo
        .listings_by_id(reports.iter().map(|report| report.listing_id))
        .await?;
    let data = reports
        .into_iter()
        .map(|report| {
            let listing = listings.get(&report.listing_id);
            ReportResponse::new(report, listing)
        })
        .collect();
    Ok(Json(Page::new(data, total, paging)))
}

// ── POST /moderation/reports/:id/resolve ───────────────────────
pub async fn resolve(
    State(state): State<AppState>,
    Admin(admin): Admin,
    Path(id): Path<String>,
    ValidJson(input): ValidJson<ModerationInput>,
) -> Result<StatusCode> {
    let report = state.repo.find_open_report(&id).await?;
    match input.action {
        ModerationAction::Dismiss => {
            let id = report.id.ok_or(AppError::NotFound)?;
            state.repo.dismiss_report(id, admin.id).await?;
        }
        ModerationAction::Remove => {
            let listing_id = report.listing_id.to_hex();
            match state.repo.delete_listing(&listing_id, None).await {
                Ok(listing) => {
                    state.events.listing_deleted(&listing_id, listing.seller_id);
                    close_offers(&state, &listing).await?;
                    notify_removed(&state, &listing);
                }
                // Already gone; the reports still need settling.
                Err(AppError::NotFound) => {}
                Err(error) => return Err(error),
            }
            state
                .repo
                .resolve_reports_of(report.listing_id, admin.id)
                .await?;
        }
    }
    Ok(StatusCode::NO_CONTENT)
}
