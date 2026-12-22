"""Runs against the ClickHouse server named by CLICKHOUSE_TEST_HOST, in a database of its own."""

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from clickhouse_driver import Client
from fastapi.testclient import TestClient

from analytics_service.main import app

ADMIN = {"x-internal-service-token": "internal", "x-user-roles": "user, admin"}


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "internal")
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> Iterator[Client]:
    host = os.getenv("CLICKHOUSE_TEST_HOST")
    if not host:
        pytest.skip("CLICKHOUSE_TEST_HOST is not set")
    name = f"analytics_{uuid.uuid4().hex}"
    monkeypatch.setenv("CLICKHOUSE_HOST", host)
    monkeypatch.setenv("CLICKHOUSE_PORT", os.getenv("CLICKHOUSE_TEST_PORT", "9000"))
    monkeypatch.setenv("CLICKHOUSE_USER", "polymarket")
    monkeypatch.setenv("CLICKHOUSE_PASSWORD", "test")
    monkeypatch.setenv("CLICKHOUSE_DB", name)
    with Client(
        host, int(os.getenv("CLICKHOUSE_TEST_PORT", "9000")), user="polymarket", password="test"
    ) as client:
        schema = Path(__file__).parents[3] / "infra/db/clickhouse/init.sql"
        sql = schema.read_text().replace("polymarket_analytics", name)
        for _ in range(2):  # it must be possible to apply it again
            for statement in sql.split(";"):
                if statement.strip():
                    client.execute(statement)
        client.execute(f"USE {name}")
        yield client
        client.execute(f"DROP DATABASE {name}")


def add(client: Client, event: str, days_ago: float = 0, **fields: object) -> None:
    row = {"category": "", "amount_cents": None, "currency": "", **fields}
    row |= {"event_type": event, "created_at": datetime.now(UTC) - timedelta(days=days_ago)}
    client.execute(f"INSERT INTO events ({', '.join(row)}) VALUES", [row])


@pytest.mark.parametrize("path", ["overview", "daily", "categories"])
def test_only_admins_that_come_through_the_gateway_get_figures(
    api: TestClient, path: str
) -> None:
    url = f"/analytics/{path}"
    assert api.get(url).status_code == 401
    assert api.get(url, headers=ADMIN | {"x-internal-service-token": "x"}).status_code == 401
    assert api.get(url, headers=ADMIN | {"x-user-roles": "user"}).status_code == 403
    assert api.get(url, headers=ADMIN | {"x-user-roles": "administrator"}).status_code == 403


def test_outages_are_reported_without_details(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CLICKHOUSE_HOST", "127.0.0.1")
    monkeypatch.setenv("CLICKHOUSE_PORT", "1")
    response = api.get("/analytics/overview", headers=ADMIN)
    assert (response.status_code, response.json()) == (503, {"detail": "Analytics are unavailable"})
    assert api.get("/health").status_code == 200


def test_overview_compares_with_the_period_before(api: TestClient, database: Client) -> None:
    for days_ago in (0, 1, 8, 20):
        add(database, "users_registered", days_ago)
    events = api.get("/analytics/overview?days=7", headers=ADMIN).json()["events"]
    assert events["users_registered"] == {"current": 2, "previous": 1}
    assert events["listings_sold"] == {"current": 0, "previous": 0}


def test_daily_fills_the_gaps_and_keeps_currencies_apart(
    api: TestClient, database: Client
) -> None:
    add(database, "listings_created", category="auto", amount_cents=999, currency="RON")
    add(database, "payments_completed", amount_cents=1500, currency="RON")
    add(database, "payments_completed", amount_cents=500, currency="RON")
    add(database, "payments_completed", amount_cents=70, currency="EUR")
    add(database, "payments_completed", 2, amount_cents=10, currency="EUR")
    data = api.get("/analytics/daily?days=3", headers=ADMIN).json()["data"]
    assert len(data) == 3
    assert data[-1]["day"] == datetime.now(UTC).date().isoformat()
    assert data[-1]["revenue"] == {"RON": 2000, "EUR": 70}
    assert (data[-1]["listings_created"], data[-1]["payments_completed"]) == (1, 3)
    assert data[1]["payments_completed"] == 0
    assert data[0]["revenue"] == {"EUR": 10}


def test_categories_are_ranked(api: TestClient, database: Client) -> None:
    for category in ("auto", "auto", "casa"):
        add(database, "listings_created", category=category)
    add(database, "listings_sold", category="auto")
    add(database, "users_registered")
    assert api.get("/analytics/categories", headers=ADMIN).json()["data"] == [
        {"category": "auto", "created": 2, "sold": 1},
        {"category": "casa", "created": 1, "sold": 0},
    ]


@pytest.mark.parametrize("days", ["0", "91", "x", "1; DROP TABLE events"])
def test_the_period_is_bounded(api: TestClient, database: Client, days: str) -> None:
    assert api.get("/analytics/daily", params={"days": days}, headers=ADMIN).status_code == 422
