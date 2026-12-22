"""Recommendations: from the graph of views for the site, and a small rule-based
ranker that the polyglot lab calls."""

import asyncio
import hmac
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Any
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from neo4j import AsyncGraphDatabase
from neo4j.exceptions import DriverError, Neo4jError
from pydantic import BaseModel, Field

from ml_service.events import consume
from ml_service.graph import Graph


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    token = os.environ["INTERNAL_SERVICE_TOKEN"]
    if not token:
        raise RuntimeError("INTERNAL_SERVICE_TOKEN is required")
    driver = AsyncGraphDatabase.driver(
        os.environ["NEO4J_URI"],
        auth=(os.environ["NEO4J_USER"], os.environ["NEO4J_PASSWORD"]),
        connection_timeout=5,
        max_transaction_retry_time=5,
    )
    listings = httpx.AsyncClient(
        base_url=os.getenv("LISTING_SERVICE_URL", "http://localhost:4002"),
        headers={"X-Internal-Service-Token": token},
        timeout=5,
    )
    async with driver, listings:
        app.state.graph = Graph(driver)
        app.state.listings = listings
        app.state.token = token
        await app.state.graph.prepare()
        brokers = os.getenv("KAFKA_BROKERS")
        consumer = asyncio.create_task(consume(app.state.graph, brokers)) if brokers else None
        yield
        if consumer:
            consumer.cancel()


app = FastAPI(
    title="ML Service", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None
)


def signed_in_user(
    request: Request,
    x_internal_service_token: Annotated[str, Header()] = "",
    x_user_id: Annotated[str, Header()] = "",
) -> str:
    """The gateway proves itself with the internal token and vouches for the user."""
    if not hmac.compare_digest(
        request.app.state.token.encode(), x_internal_service_token.encode()
    ):
        raise HTTPException(401, "Authentication required")
    try:
        return str(UUID(x_user_id))
    except ValueError:
        raise HTTPException(401, "Authentication required") from None


User = Annotated[str, Depends(signed_in_user)]


class View(BaseModel):
    listing_id: str = Field(pattern=r"^[0-9a-f]{24}$")


@app.exception_handler(Neo4jError)
@app.exception_handler(DriverError)
@app.exception_handler(httpx.HTTPError)
async def unavailable(_: Request, __: Exception) -> JSONResponse:
    return JSONResponse({"detail": "Recommendations are unavailable"}, 503)


@app.get("/ml/recommendations")
async def recommendations(
    request: Request, user_id: User, limit: Annotated[int, Query(ge=1, le=24)] = 12
) -> dict[str, Any]:
    """Listings that people with similar interests looked at; empty for newcomers."""
    # Some of them are sold by now, or belong to the user.
    ids = await request.app.state.graph.similar(user_id, limit * 3)
    if not ids:
        return {"data": []}
    response = await request.app.state.listings.post("/internal/listings/by-ids", json={"ids": ids})
    response.raise_for_status()
    found = [listing for listing in response.json()["data"] if listing["seller_id"] != user_id]
    return {"data": found[:limit]}


@app.post("/ml/events/view", status_code=204)
async def record_view(request: Request, user_id: User, view: View) -> None:
    await request.app.state.graph.view(user_id, view.listing_id)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "python-ml"}


@app.get("/health/ready")
async def ready_check(request: Request) -> dict[str, str]:
    await request.app.state.graph.ping()
    return {"status": "ok"}


# ── Rule-based ranker for the polyglot lab ─────────────────────


class ListingSignal(BaseModel):
    title: str = Field(default="")
    category: str = Field(default="general")
    price: float = Field(default=0, ge=0)
    location: str = Field(default="")


CATALOG: dict[str, list[dict[str, float | str]]] = {
    "electronics": [
        {"item": "USB-C docking station", "score": 0.92},
        {"item": "Protective laptop sleeve", "score": 0.87},
        {"item": "Wireless ergonomic mouse", "score": 0.81},
    ],
    "vehicles": [
        {"item": "Extended warranty inspection", "score": 0.89},
        {"item": "Winter tire package", "score": 0.84},
        {"item": "Dash camera kit", "score": 0.78},
    ],
    "real_estate": [
        {"item": "Virtual tour package", "score": 0.9},
        {"item": "Energy certificate assistance", "score": 0.83},
        {"item": "Moving services quote", "score": 0.77},
    ],
    "general": [
        {"item": "Featured listing boost", "score": 0.82},
        {"item": "Buyer protection badge", "score": 0.79},
        {"item": "Local pickup reminder", "score": 0.74},
    ],
}


def normalize_category(category: str) -> str:
    key = category.strip().lower().replace("-", "_")
    return key if key in CATALOG else "general"


def price_band(price: float) -> str:
    if price >= 5000:
        return "premium"
    if price >= 500:
        return "mid_market"
    return "entry"


def recommendations_for(signal: ListingSignal) -> dict:
    category = normalize_category(signal.category)
    band = price_band(signal.price)
    base = CATALOG[category]
    price_multiplier = {"premium": 1.08, "mid_market": 1.0, "entry": 0.94}[band]

    recommendations = [
        {
            "item": item["item"],
            "score": round(float(item["score"]) * price_multiplier, 4),
            "reason": f"{category}:{band}",
        }
        for item in base
    ]

    return {
        "service": "python-ml",
        "provider": "Python-ML-Node",
        "model": "category-price-ranker-v1",
        "category": category,
        "price_band": band,
        "recommendations": recommendations,
    }


@app.get("/recommend")
def get_recommendation(
    category: str = Query(default="general"),
    price: float = Query(default=0, ge=0),
    title: str = Query(default=""),
    location: str = Query(default=""),
):
    return recommendations_for(
        ListingSignal(
            title=title,
            category=category,
            price=price,
            location=location,
        )
    )


@app.post("/recommend")
def recommend_for_listing(signal: ListingSignal):
    return recommendations_for(signal)
