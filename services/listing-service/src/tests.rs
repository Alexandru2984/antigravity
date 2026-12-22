//! End-to-end tests of the HTTP API against a real MongoDB.
//! Needs `MONGODB_URI`; every test works in a database of its own.

use axum::{
    body::Body,
    http::{Method, Request, StatusCode},
    Router,
};
use bson::{doc, Document};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tokio_util::task::TaskTracker;
use tower::ServiceExt;
use uuid::Uuid;

use crate::{
    consumer::{self, Event},
    db::Repo,
    events::Events,
    router, AppState, AppStateInner,
};

const TOKEN: &str = "internal-token";
const IMAGE: &str = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

struct App {
    router: Router,
    state: AppState,
    log: Arc<Mutex<Vec<(String, Value)>>>,
    db: mongodb::Database,
}

#[derive(Clone, Copy)]
struct User(Uuid, &'static str);

impl User {
    fn new() -> Self {
        User(Uuid::new_v4(), "user")
    }
    fn admin() -> Self {
        User(Uuid::new_v4(), "admin")
    }
}

impl App {
    async fn start() -> Self {
        let uri = std::env::var("MONGODB_URI").expect("MONGODB_URI must point to a test MongoDB");
        let name = format!("listing_test_{}", Uuid::new_v4().simple());
        let repo = Repo::connect(&uri, &name).await.unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let state = Arc::new(AppStateInner {
            repo,
            events: Events::Memory(log.clone()),
            internal_service_token: TOKEN.into(),
            tasks: TaskTracker::new(),
        });
        let client = mongodb::Client::with_uri_str(&uri).await.unwrap();
        App {
            router: router(state.clone()),
            state,
            log,
            db: client.database(&name),
        }
    }

    async fn stop(self) {
        self.db.drop().await.unwrap();
    }

    async fn call(
        &self,
        user: Option<User>,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut request = Request::builder().method(method).uri(path);
        if let Some(User(id, role)) = user {
            request = request
                .header("x-internal-service-token", TOKEN)
                .header("x-user-id", id.to_string())
                .header("x-user-roles", role);
        }
        let body = match body {
            Some(json) => {
                request = request.header("content-type", "application/json");
                Body::from(json.to_string())
            }
            None => Body::empty(),
        };
        let response = self
            .router
            .clone()
            .oneshot(request.body(body).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn get(&self, user: Option<User>, path: &str) -> Value {
        let (status, body) = self.call(user, Method::GET, path, None).await;
        assert_eq!(status, StatusCode::OK, "GET {path}: {body}");
        body
    }

    async fn post(&self, user: User, path: &str, body: Value) -> (StatusCode, Value) {
        self.call(Some(user), Method::POST, path, Some(body)).await
    }

    async fn publish(&self, seller: User, patch: Value) -> String {
        let (status, body) = self.post(seller, "/listings", listing(patch)).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body["id"].as_str().unwrap().to_string()
    }

    /// Waits for background work, then returns the notifications sent so far.
    async fn notifications(&self) -> Vec<(String, String)> {
        while !self.state.tasks.is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        self.log
            .lock()
            .unwrap()
            .iter()
            .filter(|(topic, _)| topic == "polymarket.notifications.send")
            .map(|(_, body)| {
                let text = |key: &str| body[key].as_str().unwrap().to_string();
                (text("type"), text("user_id"))
            })
            .collect()
    }

    fn topics(&self) -> Vec<String> {
        self.log
            .lock()
            .unwrap()
            .iter()
            .map(|e| e.0.clone())
            .collect()
    }

    async fn expire(&self, id: &str) {
        self.db
            .collection::<Document>("listings")
            .update_one(
                doc! { "_id": bson::oid::ObjectId::parse_str(id).unwrap() },
                doc! { "$set": { "expires_at": bson::DateTime::from_millis(0) } },
            )
            .await
            .unwrap();
    }
}

fn listing(patch: Value) -> Value {
    let mut body = json!({
        "title": "Bicicletă de oraș",
        "description": "Stare foarte bună, folosită un sezon.",
        "price": 50_000,
        "negotiable": true,
        "condition": "used",
        "category": "sport",
        "subcategory": "biciclete",
        "location": { "city": "Cluj-Napoca", "county": "Cluj", "lat": 46.77, "lng": 23.59 },
        "image_ids": [format!("{IMAGE}.webp")],
    });
    for (key, value) in patch.as_object().unwrap() {
        body[key] = value.clone();
    }
    body
}

fn ids(page: &Value) -> Vec<&str> {
    let rows = page["data"].as_array().unwrap();
    rows.iter().map(|row| row["id"].as_str().unwrap()).collect()
}

#[tokio::test]
async fn publishes_the_whole_document() {
    let app = App::start().await;
    let seller = User::new();
    let id = app.publish(seller, json!({})).await;

    let body = app.get(None, &format!("/listings/{id}")).await;
    assert_eq!(
        body["images"][0]["thumbnail"],
        format!("/api/v1/images/{IMAGE}_sm.webp")
    );
    assert_eq!(body["location"]["lat"], 46.77);

    let (topic, event) = app.log.lock().unwrap()[0].clone();
    assert_eq!(topic, "polymarket.listings.created");
    for field in [
        "id",
        "title",
        "description",
        "price",
        "seller_id",
        "location",
        "expires_at",
    ] {
        assert!(!event[field].is_null(), "event lacks {field}");
    }
    app.stop().await;
}

#[tokio::test]
async fn writes_need_a_verified_caller() {
    let app = App::start().await;
    let id = app.publish(User::new(), json!({})).await;

    // Headers alone prove nothing without the gateway's token.
    for token in [None, Some("wrong")] {
        let mut request = Request::builder()
            .method(Method::DELETE)
            .uri(format!("/listings/{id}"))
            .header("x-user-id", Uuid::new_v4().to_string())
            .header("x-user-roles", "admin");
        if let Some(token) = token {
            request = request.header("x-internal-service-token", token);
        }
        let response = app
            .router
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    let (status, _) = app
        .call(None, Method::GET, "/internal/listings", None)
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    app.stop().await;
}

#[tokio::test]
async fn strangers_cannot_touch_a_listing() {
    let app = App::start().await;
    let (owner, stranger) = (User::new(), User::new());
    let id = app.publish(owner, json!({})).await;

    for (method, path, body) in [
        (
            Method::PUT,
            format!("/listings/{id}"),
            Some(listing(json!({ "price": 1 }))),
        ),
        (Method::DELETE, format!("/listings/{id}"), None),
        (Method::POST, format!("/listings/{id}/mark-sold"), None),
        (Method::POST, format!("/listings/{id}/renew"), None),
    ] {
        let (status, _) = app.call(Some(stranger), method, &path, body).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
    }
    assert_eq!(
        app.get(None, &format!("/listings/{id}")).await["price"],
        50_000
    );
    app.stop().await;
}

#[tokio::test]
async fn hidden_listings_stay_hidden() {
    let app = App::start().await;
    let seller = User::new();
    let live = app.publish(seller, json!({})).await;
    let expired = app.publish(seller, json!({})).await;
    app.expire(&expired).await;
    let deleted = app.publish(seller, json!({})).await;
    let path = format!("/listings/{deleted}");
    assert_eq!(
        app.call(Some(seller), Method::DELETE, &path, None).await.0,
        204
    );

    assert_eq!(ids(&app.get(None, "/listings").await), [live.as_str()]);
    let all = app
        .get(None, &format!("/listings?ids={live},{deleted},junk"))
        .await;
    assert_eq!(ids(&all), [live.as_str()]);
    for status in ["deleted", "draft", "expired"] {
        let path = format!("/listings?status={status}");
        assert_eq!(app.call(None, Method::GET, &path, None).await.0, 422);
    }
    assert_eq!(app.call(None, Method::GET, &path, None).await.0, 404);
    assert_eq!(
        app.get(None, &format!("/listings/{expired}")).await["status"],
        "expired"
    );
    assert_eq!(
        app.call(None, Method::GET, "/listings/not-an-id", None)
            .await
            .0,
        404
    );
    app.stop().await;
}

#[tokio::test]
async fn paging_cannot_be_abused() {
    let app = App::start().await;
    let page = app
        .get(None, "/listings?page=18446744073709551615&limit=0")
        .await;
    assert_eq!(
        (page["page"].as_u64(), page["limit"].as_u64()),
        (Some(1000), Some(1))
    );
    app.stop().await;
}

#[tokio::test]
async fn editing_changes_every_field_and_keeps_bson_types() {
    let app = App::start().await;
    let seller = User::new();
    let id = app.publish(seller, json!({})).await;
    let change = listing(json!({
        "title": "iPhone 15 Pro", "price": 300_000, "currency": "EUR", "condition": null,
        "category": "electronice", "subcategory": null, "image_ids": [],
        "location": { "city": "Iași", "county": "Iași" }, "attributes": { "storage_gb": 256 },
    }));

    let path = format!("/listings/{id}");
    let (status, body) = app
        .call(Some(seller), Method::PUT, &path, Some(change))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["currency"], "EUR");
    assert_eq!(body["category"], "electronice");
    assert_eq!(body["subcategory"], Value::Null);
    assert_eq!(body["location"]["city"], "Iași");
    assert_eq!(body["images"], json!([]));
    assert_eq!(body["attributes"]["storage_gb"], 256);
    assert_eq!(body["price_history"].as_array().unwrap().len(), 2);
    assert!(app
        .topics()
        .contains(&"polymarket.listings.updated".to_string()));

    // The collection validator only accepts real dates and integers.
    let raw = app
        .db
        .collection::<Document>("listings")
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap();
    assert!(raw.get_datetime("updated_at").is_ok());
    assert!(raw.get_i64("price").is_ok());
    app.stop().await;
}

#[tokio::test]
async fn a_listing_can_be_sold_and_relisted() {
    let app = App::start().await;
    let seller = User::new();
    let id = app.publish(seller, json!({})).await;

    let (status, body) = app
        .post(seller, &format!("/listings/{id}/mark-sold"), json!({}))
        .await;
    assert_eq!((status, &body["status"]), (StatusCode::OK, &json!("sold")));
    assert!(ids(&app.get(None, "/listings").await).is_empty());
    let edit = app
        .call(
            Some(seller),
            Method::PUT,
            &format!("/listings/{id}"),
            Some(listing(json!({}))),
        )
        .await;
    assert_eq!(edit.0, StatusCode::CONFLICT);

    let (status, _) = app
        .post(seller, &format!("/listings/{id}/renew"), json!({}))
        .await;
    assert_eq!(status, StatusCode::OK);
    app.expire(&id).await;
    app.post(seller, &format!("/listings/{id}/renew"), json!({}))
        .await;
    assert_eq!(ids(&app.get(None, "/listings").await), [id.as_str()]);
    app.stop().await;
}

#[tokio::test]
async fn filters_and_sorts() {
    let app = App::start().await;
    let seller = User::new();
    let bike = app.publish(seller, json!({})).await;
    let phone = app
        .publish(seller, json!({
            "title": "Telefon Samsung", "price": 90_000, "condition": "new",
            "category": "electronice", "subcategory": "telefoane",
            "location": { "city": "București", "county": "București", "lat": 44.43, "lng": 26.10 },
        }))
        .await;
    let flat = app
        .publish(
            seller,
            json!({
                "title": "Apartament 2 camere", "price": 80_000, "currency": "EUR",
                "category": "imobiliare", "subcategory": "apartamente",
            }),
        )
        .await;

    for (query, expected) in [
        ("category=electronice", vec![&phone]),
        ("condition=new", vec![&phone]),
        ("q=samsung", vec![&phone]),
        ("county=Cluj&sort=price_asc", vec![&bike, &flat]),
        // A price bound applies to lei unless a currency is named.
        ("min_price=60000", vec![&phone]),
        ("max_price=100000&currency=EUR", vec![&flat]),
        ("lat=46.8&lng=23.6&radius_km=30&category=sport", vec![&bike]),
        (
            "lat=46.8&lng=23.6&radius_km=30&category=electronice",
            vec![],
        ),
        ("sort=price_desc", vec![&phone, &flat, &bike]),
    ] {
        let page = app.get(None, &format!("/listings?{query}")).await;
        assert_eq!(ids(&page), expected, "{query}");
        assert_eq!(page["total"], expected.len());
    }

    let categories = app.get(None, "/listings/categories").await;
    assert_eq!(categories["total"], 3);
    app.stop().await;
}

#[tokio::test]
async fn the_price_guide_needs_enough_comparable_listings() {
    let app = App::start().await;
    let seller = User::new();
    for price in [0, 10_000, 20_000, 30_000, 40_000] {
        app.publish(seller, json!({ "price": price })).await;
    }
    app.publish(seller, json!({ "price": 99, "currency": "EUR" }))
        .await;
    let path = "/listings/price-guide?category=sport&currency=RON";

    let guide = app.get(None, path).await;
    assert_eq!(guide["count"], 4);
    assert_eq!(guide["median"], Value::Null);

    app.publish(seller, json!({ "price": 50_000 })).await;
    let guide = app.get(None, path).await;
    assert_eq!(
        guide,
        json!({ "count": 5, "low": 20_000, "median": 30_000, "high": 40_000 })
    );

    let (status, _) = app
        .call(
            None,
            Method::GET,
            "/listings/price-guide?category=sport",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    app.stop().await;
}

#[tokio::test]
async fn similar_listings_prefer_the_same_kind_and_price() {
    let app = App::start().await;
    let seller = User::new();
    let id = app.publish(seller, json!({})).await;
    let far = app.publish(seller, json!({ "price": 500_000 })).await;
    let near = app.publish(seller, json!({ "price": 51_000 })).await;
    let other_kind = app
        .publish(seller, json!({ "subcategory": "camping" }))
        .await;
    app.publish(seller, json!({ "category": "auto", "subcategory": null }))
        .await;

    let similar = app.get(None, &format!("/listings/{id}/similar")).await;
    assert_eq!(ids(&similar), [near, far, other_kind]);
    app.stop().await;
}

#[tokio::test]
async fn views_ignore_the_owner() {
    let app = App::start().await;
    let seller = User::new();
    let path = format!("/listings/{}", app.publish(seller, json!({})).await);
    let view = format!("{path}/view");
    for viewer in [Some(seller), None, Some(User::new())] {
        app.get(viewer, &path).await;
        assert_eq!(app.call(viewer, Method::POST, &view, None).await.0, 204);
    }
    assert_eq!(app.get(None, &path).await["views"], 2);
    app.stop().await;
}

#[tokio::test]
async fn favorites_count_once_and_announce_price_drops() {
    let app = App::start().await;
    let (seller, fan) = (User::new(), User::new());
    let id = app.publish(seller, json!({})).await;
    let path = format!("/listings/{id}");
    let favorite = format!("{path}/favorite");

    for _ in 0..3 {
        assert_eq!(
            app.call(Some(fan), Method::PUT, &favorite, None).await.0,
            204
        );
    }
    assert_eq!(
        app.call(Some(seller), Method::PUT, &favorite, None).await.0,
        422
    );
    assert_eq!(app.get(None, &path).await["favorites_count"], 1);
    assert_eq!(
        ids(&app.get(Some(fan), "/listings/favorites").await),
        [id.as_str()]
    );
    assert!(ids(&app.get(Some(User::new()), "/listings/favorites").await).is_empty());

    let edit = |price: i64| {
        app.call(
            Some(seller),
            Method::PUT,
            &path,
            Some(listing(json!({ "price": price }))),
        )
    };
    assert_eq!(edit(60_000).await.0, 200);
    assert!(app.notifications().await.is_empty());
    assert_eq!(edit(40_000).await.0, 200);
    assert_eq!(
        app.notifications().await,
        [("price_drop".into(), fan.0.to_string())]
    );

    for _ in 0..2 {
        assert_eq!(
            app.call(Some(fan), Method::DELETE, &favorite, None).await.0,
            204
        );
    }
    assert_eq!(app.get(None, &path).await["favorites_count"], 0);
    app.stop().await;
}

#[tokio::test]
async fn offers_follow_the_rules() {
    let app = App::start().await;
    let (seller, buyer) = (User::new(), User::new());
    let id = app.publish(seller, json!({})).await;
    let fixed = app.publish(seller, json!({ "negotiable": false })).await;
    let offer = |listing: &str, amount: i64| json!({ "listing_id": listing, "amount": amount });

    assert_eq!(app.post(seller, "/offers", offer(&id, 100)).await.0, 422);
    assert_eq!(app.post(buyer, "/offers", offer(&id, 50_001)).await.0, 422);
    assert_eq!(app.post(buyer, "/offers", offer(&id, 0)).await.0, 422);
    assert_eq!(app.post(buyer, "/offers", offer(&fixed, 100)).await.0, 422);

    let (status, created) = app.post(buyer, "/offers", offer(&id, 45_000)).await;
    assert_eq!(status, StatusCode::CREATED);
    let offer_id = created["id"].as_str().unwrap();

    // Neither the buyer nor a stranger may accept on the seller's behalf.
    for user in [buyer, User::new()] {
        let path = format!("/offers/{offer_id}/accept");
        assert_eq!(app.post(user, &path, json!({})).await.0, 404);
    }
    assert!(ids(&app.get(Some(User::new()), "/offers").await).is_empty());
    assert_eq!(
        ids(&app.get(Some(seller), "/offers?role=seller").await),
        [offer_id]
    );

    let accept = format!("/offers/{offer_id}/accept");
    let (status, body) = app.post(seller, &accept, json!({})).await;
    assert_eq!(
        (status, &body["status"]),
        (StatusCode::OK, &json!("accepted"))
    );
    assert_eq!(app.post(seller, &accept, json!({})).await.0, 404);
    assert_eq!(
        app.notifications().await,
        [
            ("offer_received".into(), seller.0.to_string()),
            ("offer_accepted".into(), buyer.0.to_string()),
        ]
    );
    app.stop().await;
}

#[tokio::test]
async fn parallel_offers_leave_a_single_pending_one() {
    let app = App::start().await;
    let (seller, buyer) = (User::new(), User::new());
    let id = app.publish(seller, json!({})).await;
    let body = json!({ "listing_id": id, "amount": 40_000 });

    let attempts = (0..4).map(|_| app.post(buyer, "/offers", body.clone()));
    let statuses: Vec<_> = futures::future::join_all(attempts).await;
    let created = statuses.iter().filter(|(status, _)| *status == 201).count();
    let conflicts = statuses.iter().filter(|(status, _)| *status == 409).count();
    assert_eq!((created, conflicts), (1, 3));

    app.post(seller, &format!("/listings/{id}/mark-sold"), json!({}))
        .await;
    let offers = app.get(Some(buyer), "/offers").await;
    assert_eq!(offers["data"][0]["status"], "closed");
    assert_eq!(app.post(buyer, "/offers", body).await.0, 409);
    app.stop().await;
}

#[tokio::test]
async fn saved_searches_match_new_listings() {
    let app = App::start().await;
    let (seller, buyer) = (User::new(), User::new());
    let save = |user: User, filters: Value| {
        app.post(
            user,
            "/saved-searches",
            json!({ "name": "căutare", "filters": filters }),
        )
    };
    assert_eq!(
        save(buyer, json!({ "q": "BICICLETA oras", "max_price": 60_000 }))
            .await
            .0,
        201
    );
    assert_eq!(save(buyer, json!({ "category": "sport" })).await.0, 201);
    assert_eq!(save(seller, json!({ "category": "sport" })).await.0, 201);
    for filters in [
        json!({ "category": "auto" }),
        json!({ "min_price": 60_000 }),
        json!({ "max_price": 60_000, "currency": "EUR" }),
        json!({ "county": "Iași" }),
        json!({ "q": "tractor" }),
    ] {
        assert_eq!(save(User::new(), filters).await.0, 201);
    }

    app.publish(seller, json!({})).await;
    assert_eq!(
        app.notifications().await,
        [("saved_search_match".into(), buyer.0.to_string())]
    );

    let searches = app.get(Some(buyer), "/saved-searches").await;
    let path = format!("/saved-searches/{}", ids(&searches)[0]);
    assert_eq!(
        app.call(Some(seller), Method::DELETE, &path, None).await.0,
        404
    );
    assert_eq!(
        app.call(Some(buyer), Method::DELETE, &path, None).await.0,
        204
    );
    app.stop().await;
}

#[tokio::test]
async fn moderators_can_remove_reported_listings() {
    let app = App::start().await;
    let (seller, admin) = (User::new(), User::admin());
    let id = app.publish(seller, json!({})).await;
    let path = format!("/listings/{id}/report");

    assert_eq!(
        app.post(seller, &path, json!({ "reason": "scam" })).await.0,
        422
    );
    let reporter = User::new();
    for user in [reporter, reporter, User::new()] {
        assert_eq!(
            app.post(user, &path, json!({ "reason": "scam" })).await.0,
            202
        );
    }
    let reports = "/moderation/reports";
    assert_eq!(
        app.call(Some(seller), Method::GET, reports, None).await.0,
        403
    );

    let open = app.get(Some(admin), reports).await;
    assert_eq!(open["total"], 2);
    let resolve = format!("{reports}/{}/resolve", ids(&open)[0]);
    let action = json!({ "action": "remove" });
    assert_eq!(app.post(seller, &resolve, action.clone()).await.0, 403);
    assert_eq!(app.post(admin, &resolve, action).await.0, 204);

    assert_eq!(app.get(Some(admin), reports).await["total"], 0);
    assert!(ids(&app.get(None, "/listings").await).is_empty());
    assert_eq!(
        app.notifications().await,
        [("listing_removed".into(), seller.0.to_string())]
    );
    app.stop().await;
}

#[tokio::test]
async fn seller_stats_add_up() {
    let app = App::start().await;
    let (seller, buyer) = (User::new(), User::new());
    let empty = app.get(Some(seller), "/listings/mine/stats").await;
    assert_eq!(empty["active"], 0);

    let id = app.publish(seller, json!({})).await;
    let sold = app.publish(seller, json!({})).await;
    let expired = app.publish(seller, json!({})).await;
    app.post(seller, &format!("/listings/{sold}/mark-sold"), json!({}))
        .await;
    app.expire(&expired).await;
    app.post(
        buyer,
        "/offers",
        json!({ "listing_id": id, "amount": 1000 }),
    )
    .await;
    app.call(
        Some(buyer),
        Method::PUT,
        &format!("/listings/{id}/favorite"),
        None,
    )
    .await;

    let stats = app.get(Some(seller), "/listings/mine/stats").await;
    assert_eq!(
        stats,
        json!({ "active": 1, "sold": 1, "expired": 1, "views": 0, "favorites": 1, "pending_offers": 1 })
    );
    for (status, id) in [("active", &id), ("sold", &sold), ("expired", &expired)] {
        let page = app
            .get(Some(seller), &format!("/listings/mine?status={status}"))
            .await;
        assert_eq!(ids(&page), [id.as_str()]);
    }
    app.stop().await;
}

#[tokio::test]
async fn account_events_clean_up_after_a_user() {
    let app = App::start().await;
    let (leaver, other) = (User::new(), User::new());
    let theirs = app.publish(leaver, json!({})).await;
    let kept = app.publish(other, json!({})).await;
    app.call(
        Some(leaver),
        Method::PUT,
        &format!("/listings/{kept}/favorite"),
        None,
    )
    .await;
    app.post(
        leaver,
        "/offers",
        json!({ "listing_id": kept, "amount": 1000 }),
    )
    .await;

    consumer::handle(&app.state, &Event::Disabled(leaver.0))
        .await
        .unwrap();
    assert_eq!(
        app.get(None, &format!("/listings/{theirs}")).await["status"],
        "expired"
    );

    for _ in 0..2 {
        consumer::handle(&app.state, &Event::Deleted(leaver.0))
            .await
            .unwrap();
    }
    assert_eq!(
        app.call(None, Method::GET, &format!("/listings/{theirs}"), None)
            .await
            .0,
        404
    );
    assert_eq!(
        app.get(None, &format!("/listings/{kept}")).await["favorites_count"],
        0
    );
    assert_eq!(
        app.get(Some(other), "/offers?role=seller").await["total"],
        0
    );
    app.stop().await;
}

#[tokio::test]
async fn export_walks_all_live_listings() {
    let app = App::start().await;
    let seller = User::new();
    for _ in 0..3 {
        app.publish(seller, json!({})).await;
    }
    let first = app.get(Some(seller), "/internal/listings?limit=2").await;
    let next = first["next"].as_str().unwrap();
    let second = app
        .get(
            Some(seller),
            &format!("/internal/listings?limit=2&after={next}"),
        )
        .await;
    assert_eq!((ids(&first).len(), ids(&second).len()), (2, 1));
    assert_eq!(second["next"], Value::Null);
    app.stop().await;
}

#[tokio::test]
async fn deals_follow_the_accepted_offer_and_the_payment() {
    let app = App::start().await;
    let (seller, buyer, rival) = (User::new(), User::new(), User::new());
    let id = app
        .publish(seller, json!({ "price": 10_000, "negotiable": true }))
        .await;
    let deal = |user: User| {
        let path = format!("/internal/listings/{id}/deal?buyer={}", user.0);
        let app = &app;
        async move { app.get(Some(User::new()), &path).await }
    };

    let before = deal(buyer).await;
    assert_eq!(before["amount"], 10_000);
    assert_eq!(before["available"], true);
    assert_eq!(before["agreed"], false);

    let offer = json!({ "listing_id": id, "amount": 8_000 });
    let (_, offer) = app.post(buyer, "/offers", offer).await;
    let accept = format!("/offers/{}/accept", offer["id"].as_str().unwrap());
    app.post(seller, &accept, json!({})).await;
    assert_eq!(deal(buyer).await["amount"], 8_000);
    assert_eq!(deal(buyer).await["agreed"], true);
    assert_eq!(deal(rival).await["amount"], 10_000);

    // The rival pays the full price first; the event may arrive twice.
    let body = json!({ "listing_id": id, "buyer_id": rival.0, "amount": 10_000 }).to_string();
    let paid = Event::parse("polymarket.payments.completed", body.as_bytes()).unwrap();
    for _ in 0..2 {
        consumer::handle(&app.state, &paid).await.unwrap();
    }
    let after = deal(rival).await;
    assert_eq!(
        (&after["agreed"], &after["available"]),
        (&json!(true), &json!(false))
    );
    let offers = app.get(Some(rival), "/offers?role=buyer").await;
    assert_eq!(offers["total"], 1);
    assert_eq!(offers["data"][0]["status"], "accepted");
    assert_eq!(
        app.get(None, &format!("/listings/{id}")).await["status"],
        "sold"
    );

    let unknown = json!({ "listing_id": "nope", "buyer_id": rival.0, "amount": 1 }).to_string();
    let unknown = Event::parse("polymarket.payments.completed", unknown.as_bytes()).unwrap();
    consumer::handle(&app.state, &unknown).await.unwrap();
    assert!(Event::parse("polymarket.payments.completed", b"{}").is_none());

    let (status, _) = app
        .call(
            None,
            Method::GET,
            &format!("/internal/listings/{id}/deal?buyer={}", buyer.0),
            None,
        )
        .await;
    assert_eq!(status, 403);
    app.stop().await;
}

#[tokio::test]
async fn listings_of_followed_sellers() {
    let app = App::start().await;
    let (one, two, other) = (User::new(), User::new(), User::new());
    let first = app.publish(one, json!({})).await;
    let second = app.publish(two, json!({})).await;
    app.publish(other, json!({})).await;
    app.post(
        one,
        &format!("/listings/{}/mark-sold", app.publish(one, json!({})).await),
        json!({}),
    )
    .await;

    let body = json!({ "seller_ids": [one.0, two.0], "limit": 10 });
    let (_, page) = app.post(other, "/internal/listings/by-sellers", body).await;
    assert_eq!(ids(&page), [second.clone(), first.clone()]);
    let (_, none) = app
        .post(
            other,
            "/internal/listings/by-sellers",
            json!({ "seller_ids": [] }),
        )
        .await;
    assert_eq!(none["total"], 0);

    let sold = app.publish(one, json!({})).await;
    app.post(one, &format!("/listings/{sold}/mark-sold"), json!({}))
        .await;
    let body = json!({ "ids": [second, sold, first, "f".repeat(24)] });
    let (_, found) = app.post(other, "/internal/listings/by-ids", body).await;
    assert_eq!(ids(&found), [second, first]);
    let body = json!({ "ids": ["nonsense"] });
    let (status, _) = app.post(other, "/internal/listings/by-ids", body).await;
    assert!(status.is_client_error());
    app.stop().await;
}
