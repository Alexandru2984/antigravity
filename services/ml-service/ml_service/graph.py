"""Who looked at what, as a graph in Neo4j."""

from neo4j import AsyncDriver

# People who looked at the same things, closest first, and what else they looked at.
# The first limit keeps very popular listings from pulling in the whole graph.
SIMILAR = """
MATCH (me:User {id: $user_id})-[:VIEWED]->(:Listing)<-[:VIEWED]-(other:User)
WITH me, other, count(*) AS overlap
ORDER BY overlap DESC, other.id
LIMIT 200
MATCH (other)-[:VIEWED]->(listing:Listing)
WHERE NOT (me)-[:VIEWED]->(listing)
RETURN listing.id AS id, sum(overlap) AS score
ORDER BY score DESC, id
LIMIT $limit
"""

VIEW = """
MERGE (u:User {id: $user_id})
MERGE (l:Listing {id: $listing_id})
MERGE (u)-[v:VIEWED]->(l)
SET v.last_viewed = datetime()
"""


class Graph:
    def __init__(self, driver: AsyncDriver) -> None:
        self._driver = driver

    async def prepare(self) -> None:
        """Without the constraints, simultaneous views would create duplicate nodes."""
        for label in ("User", "Listing"):
            await self._driver.execute_query(
                f"CREATE CONSTRAINT {label.lower()}_id IF NOT EXISTS "
                f"FOR (n:{label}) REQUIRE n.id IS UNIQUE"
            )

    async def similar(self, user_id: str, limit: int) -> list[str]:
        result = await self._driver.execute_query(
            SIMILAR, user_id=user_id, limit=limit, routing_="r"
        )
        return [record["id"] for record in result.records]

    async def view(self, user_id: str, listing_id: str) -> None:
        await self._driver.execute_query(VIEW, user_id=user_id, listing_id=listing_id)

    async def forget(self, label: str, node_id: str) -> None:
        if label not in ("User", "Listing"):
            raise ValueError(label)
        await self._driver.execute_query(
            f"MATCH (n:{label} {{id: $id}}) DETACH DELETE n", id=node_id
        )

    async def ping(self) -> None:
        await self._driver.execute_query("RETURN 1")
