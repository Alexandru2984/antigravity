import os
from collections.abc import Iterator

from clickhouse_driver import Client


def clickhouse() -> Iterator[Client]:
    """One connection per request, because the driver's client is not thread-safe."""
    with Client(
        host=os.getenv("CLICKHOUSE_HOST", "clickhouse"),
        port=int(os.getenv("CLICKHOUSE_PORT", "9000")),
        user=os.getenv("CLICKHOUSE_USER", "default"),
        password=os.getenv("CLICKHOUSE_PASSWORD", ""),
        database=os.getenv("CLICKHOUSE_DB", "polymarket_analytics"),
        connect_timeout=5,
        send_receive_timeout=15,
        settings={"max_execution_time": 10},
    ) as client:
        yield client
