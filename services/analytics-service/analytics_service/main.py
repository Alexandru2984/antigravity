"""Figures for the administrators' dashboard.

stream-processor stores the events in ClickHouse; this service only reads them.
"""

import hmac
import os
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from clickhouse_driver import Client
from clickhouse_driver.errors import Error as ClickHouseError
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from analytics_service.clickhouse import clickhouse

EVENTS = (
    "users_registered",
    "listings_created",
    "listings_sold",
    "payments_completed",
    "reviews_created",
)

app = FastAPI(title="Analytics Service", docs_url=None, redoc_url=None, openapi_url=None)


def require_admin(
    x_internal_service_token: Annotated[str, Header()] = "",
    x_user_roles: Annotated[str, Header()] = "",
) -> None:
    """The gateway proves itself with the internal token and vouches for the roles."""
    expected = os.environ["INTERNAL_SERVICE_TOKEN"]
    if not expected or not hmac.compare_digest(
        expected.encode(), x_internal_service_token.encode()
    ):
        raise HTTPException(401, "Authentication required")
    if "admin" not in (role.strip() for role in x_user_roles.split(",")):
        raise HTTPException(403, "Administrators only")


Database = Annotated[Client, Depends(clickhouse)]
Days = Annotated[int, Query(ge=1, le=90)]


@app.exception_handler(ClickHouseError)
def unavailable(_: Request, __: ClickHouseError) -> JSONResponse:
    return JSONResponse({"detail": "Analytics are unavailable"}, 503)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "analytics-service"}


@app.get("/health/ready")
def ready(database: Database) -> dict[str, str]:
    database.execute("SELECT 1")
    return {"status": "ok"}


@app.get("/analytics/overview", dependencies=[Depends(require_admin)])
def overview(database: Database, days: Days = 30) -> dict[str, Any]:
    """How often everything happened lately, next to the period before it."""
    rows = database.execute(
        """
        SELECT event_type,
               countIf(created_at >= now() - toIntervalDay(%(days)s)),
               countIf(created_at < now() - toIntervalDay(%(days)s))
        FROM events
        WHERE created_at >= now() - toIntervalDay(2 * %(days)s)
        GROUP BY event_type
        """,
        {"days": days},
    )
    found = {event: (current, previous) for event, current, previous in rows}
    return {
        "days": days,
        "events": {
            event: dict(zip(("current", "previous"), found.get(event, (0, 0)), strict=True))
            for event in EVENTS
        },
    }


@app.get("/analytics/daily", dependencies=[Depends(require_admin)])
def daily(database: Database, days: Days = 30) -> dict[str, Any]:
    """One entry for every day, including those on which nothing happened."""
    rows = database.execute(
        """
        SELECT toDate(created_at, 'UTC') AS day, event_type, currency, count(), sum(amount_cents)
        FROM events
        WHERE toDate(created_at, 'UTC') > toDate(now(), 'UTC') - %(days)s
        GROUP BY day, event_type, currency
        """,
        {"days": days},
    )
    counts: dict[date, dict[str, int]] = defaultdict(lambda: dict.fromkeys(EVENTS, 0))
    revenue: dict[date, dict[str, int]] = defaultdict(dict)
    for day, event, currency, count, amount in rows:
        if event in EVENTS:
            counts[day][event] += count
        if event == "payments_completed":
            revenue[day][currency] = amount or 0

    today = datetime.now(UTC).date()
    calendar = (today - timedelta(days=ago) for ago in reversed(range(days)))
    return {
        "data": [
            {"day": day.isoformat(), **counts[day], "revenue": revenue[day]} for day in calendar
        ]
    }


@app.get("/analytics/categories", dependencies=[Depends(require_admin)])
def categories(database: Database, days: Days = 30) -> dict[str, Any]:
    rows = database.execute(
        """
        SELECT category,
               countIf(event_type = 'listings_created') AS created,
               countIf(event_type = 'listings_sold')
        FROM events
        WHERE created_at >= now() - toIntervalDay(%(days)s) AND category != ''
        GROUP BY category
        ORDER BY created DESC, category
        LIMIT 50
        """,
        {"days": days},
    )
    return {
        "data": [
            {"category": category, "created": created, "sold": sold}
            for category, created, sold in rows
        ]
    }
