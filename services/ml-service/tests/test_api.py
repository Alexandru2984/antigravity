"""Runs against the Neo4j server named by NEO4J_TEST_URI. Every test uses new ids."""

import os
import uuid
from collections.abc import Callable, Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from ml_service.events import handle
from ml_service.main import app

TOKEN = {"x-internal-service-token": "internal"}


def listing_id() -> str:
    return uuid.uuid4().hex[:24]


def person() -> dict[str, str]:
    return TOKEN | {"x-user-id": str(uuid.uuid4())}


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    uri = os.getenv("NEO4J_TEST_URI")
    if not uri:
        pytest.skip("NEO4J_TEST_URI is not set")
    monkeypatch.setenv("NEO4J_URI", uri)
    monkeypatch.setenv("NEO4J_USER", "neo4j")
    monkeypatch.setenv("NEO4J_PASSWORD", os.getenv("NEO4J_TEST_PASSWORD", "testtest"))
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "internal")
    monkeypatch.delenv("KAFKA_BROKERS", raising=False)
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


@pytest.fixture
def shop(api: TestClient) -> Callable[..., None]:
    """Replaces listing-service. By default every listing is for sale."""

    def replace(gone: set[str] = frozenset(), sellers: dict[str, str] | None = None) -> None:  # type: ignore[assignment]
        def answer(request: httpx.Request) -> httpx.Response:
            assert request.headers["x-internal-service-token"] == "internal"
            ids = [i for i in httpx.Response(200, content=request.content).json()["ids"]]
            return httpx.Response(200, json={"data": [
                {"id": i, "seller_id": (sellers or {}).get(i, "someone")}
                for i in ids if i not in gone
            ]})

        app.state.listings = httpx.AsyncClient(
            base_url="http://listings.test",
            headers={"X-Internal-Service-Token": "internal"},
            transport=httpx.MockTransport(answer),
        )

    replace()
    return replace


def view(api: TestClient, who: dict[str, str], *listings: str) -> None:
    for listing in listings:
        response = api.post("/ml/events/view", json={"listing_id": listing}, headers=who)
        assert response.status_code == 204


def recommended(api: TestClient, who: dict[str, str], limit: int = 12) -> list[str]:
    response = api.get(f"/ml/recommendations?limit={limit}", headers=who)
    assert response.status_code == 200, response.text
    return [listing["id"] for listing in response.json()["data"]]


def test_the_closest_people_count_most(api: TestClient, shop: Callable[..., None]) -> None:
    me, twin, distant = person(), person(), person()
    a, b, c, d = (listing_id() for _ in range(4))
    view(api, me, a, b)
    view(api, twin, a, b, c)
    view(api, distant, b, d)
    view(api, distant, d)  # looking twice does not count twice
    assert recommended(api, me) == [c, d]
    assert recommended(api, me, limit=1) == [c]
    assert recommended(api, person()) == []


def test_sold_and_own_listings_are_left_out(api: TestClient, shop: Callable[..., None]) -> None:
    me, other = person(), person()
    seen, sold, own, good = (listing_id() for _ in range(4))
    view(api, me, seen)
    view(api, other, seen, sold, own, good)
    shop(gone={sold}, sellers={own: me["x-user-id"]})
    assert recommended(api, me) == [good]


def test_deleted_accounts_and_listings_leave_the_graph(
    api: TestClient, shop: Callable[..., None]
) -> None:
    me, other = person(), person()
    seen, rest, deleted = (listing_id() for _ in range(3))
    view(api, me, seen)
    view(api, other, seen, rest, deleted)

    def event(topic: str, body: str) -> None:
        assert api.portal is not None
        api.portal.call(handle, app.state.graph, f"polymarket.{topic}.deleted", body.encode())

    for malformed in ("", "[]", "{}", "null"):
        event("users", malformed)
    event("listings", f'{{"id": "{deleted}"}}')
    assert recommended(api, me) == [rest]
    event("users", f'{{"user_id": "{other["x-user-id"]}"}}')
    assert recommended(api, me) == []


def test_only_the_gateway_may_say_who_is_asking(
    api: TestClient, shop: Callable[..., None]
) -> None:
    someone = person()
    forged = someone | {"x-internal-service-token": "x"}
    for headers in ({}, TOKEN, forged, TOKEN | {"x-user-id": "x"}):
        assert api.get("/ml/recommendations", headers=headers).status_code == 401
        body = {"listing_id": listing_id()}
        assert api.post("/ml/events/view", json=body, headers=headers).status_code == 401


def test_input_is_validated(api: TestClient, shop: Callable[..., None]) -> None:
    for bad in ("x", "", "g" * 24, "a" * 25):
        response = api.post("/ml/events/view", json={"listing_id": bad}, headers=person())
        assert response.status_code == 422
    assert api.get("/ml/recommendations?limit=1000", headers=person()).status_code == 422


def test_outages_are_reported_without_details(
    api: TestClient, shop: Callable[..., None]
) -> None:
    me, other, seen = person(), person(), listing_id()
    view(api, me, seen)
    view(api, other, seen, listing_id())
    app.state.listings = httpx.AsyncClient(
        base_url="http://listings.test",
        transport=httpx.MockTransport(lambda _: httpx.Response(500, text="secret")),
    )
    response = api.get("/ml/recommendations", headers=me)
    assert (response.status_code, "secret" in response.text) == (503, False)
    assert api.get("/health/ready").status_code == 200
