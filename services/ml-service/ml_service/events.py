import asyncio
import json
import logging

from aiokafka import AIOKafkaConsumer
from aiokafka.errors import KafkaError
from neo4j.exceptions import DriverError, Neo4jError

from ml_service.graph import Graph

logger = logging.getLogger(__name__)

# Topic: which node disappears, and the field that names it.
FORGET = {
    "polymarket.users.deleted": ("User", "user_id"),
    "polymarket.listings.deleted": ("Listing", "id"),
}


async def handle(graph: Graph, topic: str, value: bytes) -> None:
    label, field = FORGET[topic]
    try:
        node_id = str(json.loads(value)[field])
    except (ValueError, KeyError, TypeError):
        logger.warning("Skipped a malformed event from %s", topic)
        return
    await graph.forget(label, node_id)


async def consume(graph: Graph, brokers: str) -> None:
    """Erases deleted accounts and listings from the graph, for as long as the service runs."""
    while True:
        consumer = AIOKafkaConsumer(
            *FORGET,
            bootstrap_servers=brokers,
            group_id="ml-service",
            auto_offset_reset="earliest",
            enable_auto_commit=False,
        )
        try:
            await consumer.start()
            async for message in consumer:
                await handle(graph, message.topic, message.value or b"")
                await consumer.commit()
        except (KafkaError, Neo4jError, DriverError, OSError) as error:
            # Nothing was committed, so the event is read again.
            logger.error("Events interrupted, retrying: %s", error)
            await asyncio.sleep(5)
        finally:
            await consumer.stop()
