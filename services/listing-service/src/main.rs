use anyhow::Result;
use axum::{
    http::{header, HeaderName, HeaderValue, Method},
    routing::{delete, get, post, put},
    Router,
};

use std::sync::Arc;
use std::time::Duration;
use tokio_util::task::TaskTracker;
use tower::ServiceBuilder;
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    request_id::MakeRequestUuid,
    timeout::TimeoutLayer,
    trace::TraceLayer,
    ServiceBuilderExt,
};

mod catalog;
mod config;
mod consumer;
mod db;
mod error;
mod events;
mod extract;
mod handlers;
mod models;
#[cfg(test)]
mod tests;

use config::Config;
use db::Repo;
use events::Events;

pub type AppState = Arc<AppStateInner>;

pub struct AppStateInner {
    pub repo: Repo,
    pub events: Events,
    pub internal_service_token: String,
    /// Work that outlives its request, finished before the process exits.
    pub tasks: TaskTracker,
}

fn cors_origins() -> Result<Vec<HeaderValue>> {
    let configured = std::env::var("CORS_ORIGINS")
        .or_else(|_| std::env::var("FRONTEND_URL"))
        .unwrap_or_else(|_| "http://localhost:3000".to_string());

    configured
        .split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .map(|origin| origin.parse::<HeaderValue>().map_err(Into::into))
        .collect()
}

fn router(state: AppState) -> Router {
    use handlers::{favorites, health, internal, listings, moderation, offers, saved_searches};

    Router::new()
        // ── Health ──────────────────────────────────────────────
        .route("/health", get(health::health))
        .route("/health/ready", get(health::ready))
        // ── Listings ────────────────────────────────────────────
        .route("/listings", get(listings::list).post(listings::create))
        .route("/listings/categories", get(listings::categories))
        .route("/listings/price-guide", get(listings::price_guide))
        .route("/listings/mine", get(listings::mine))
        .route("/listings/mine/stats", get(listings::stats))
        .route("/listings/favorites", get(favorites::list))
        .route("/listings/favorites/ids", get(favorites::ids))
        .route(
            "/listings/:id",
            get(listings::get_by_id)
                .put(listings::update)
                .delete(listings::delete),
        )
        .route("/listings/:id/similar", get(listings::similar))
        .route("/listings/:id/view", post(listings::view))
        .route("/listings/:id/mark-sold", post(listings::mark_sold))
        .route("/listings/:id/renew", post(listings::renew))
        .route("/listings/:id/report", post(listings::report))
        .route(
            "/listings/:id/favorite",
            put(favorites::add).delete(favorites::remove),
        )
        // ── Offers ──────────────────────────────────────────────
        .route("/offers", get(offers::list).post(offers::create))
        .route("/offers/:id/:action", post(offers::settle))
        // ── Saved searches ──────────────────────────────────────
        .route(
            "/saved-searches",
            get(saved_searches::list).post(saved_searches::create),
        )
        .route("/saved-searches/:id", delete(saved_searches::delete))
        // ── Moderation ──────────────────────────────────────────
        .route("/moderation/reports", get(moderation::reports))
        .route("/moderation/reports/:id/resolve", post(moderation::resolve))
        // ── Service to service ──────────────────────────────────
        .route("/internal/listings", get(internal::export))
        .route("/internal/listings/by-sellers", post(internal::by_sellers))
        .route("/internal/listings/by-ids", post(internal::by_ids))
        .route("/internal/listings/:id/deal", get(internal::deal))
        .with_state(state)
}

async fn shutdown_signal() {
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("SIGTERM handler");
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = terminate.recv() => {}
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();

    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| "listing_service=info,tower_http=info".into());
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .json()
        .init();

    let cfg = Config::from_env()?;

    let state: AppState = Arc::new(AppStateInner {
        repo: Repo::connect(&cfg.mongo_uri, &cfg.mongo_db).await?,
        events: Events::kafka(&cfg.kafka_brokers)?,
        internal_service_token: cfg.internal_service_token,
        tasks: TaskTracker::new(),
    });

    let account_events = consumer::subscribe(&cfg.kafka_brokers)?;
    tokio::spawn(consumer::run(account_events, state.clone()));

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(cors_origins()?))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            HeaderName::from_static("x-request-id"),
        ])
        .allow_credentials(true)
        .max_age(Duration::from_secs(600));

    let app = router(state.clone()).layer(
        ServiceBuilder::new()
            .layer(TraceLayer::new_for_http())
            .layer(cors)
            .layer(TimeoutLayer::new(Duration::from_secs(30)))
            .set_x_request_id(MakeRequestUuid)
            .propagate_x_request_id(),
    );

    let addr = format!("0.0.0.0:{}", cfg.port);
    tracing::info!("listing-service running on {addr}");

    let listener = tokio::net::TcpListener::bind(&addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    state.tasks.close();
    let _ = tokio::time::timeout(Duration::from_secs(5), state.tasks.wait()).await;
    Ok(())
}
