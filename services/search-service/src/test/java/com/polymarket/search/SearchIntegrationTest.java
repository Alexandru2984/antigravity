package com.polymarket.search;

import com.polymarket.search.config.OpenSearchConfig;
import com.polymarket.search.index.ListingIndex;
import com.polymarket.search.model.SearchRequest;
import com.polymarket.search.model.SearchRequest.Sort;
import com.polymarket.search.model.SearchResult;
import com.polymarket.search.model.SearchResult.Facet;
import com.polymarket.search.service.SearchService;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.opensearch.client.opensearch.OpenSearchClient;

import java.io.IOException;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Runs the real queries against the OpenSearch named by OPENSEARCH_TEST_URI. */
@EnabledIfEnvironmentVariable(named = "OPENSEARCH_TEST_URI", matches = ".+")
class SearchIntegrationTest {

    private static final Instant NOW = Instant.now();

    private static OpenSearchClient client;
    private static ListingIndex index;
    private static SearchService search;

    @BeforeAll
    static void fillIndex() throws Exception {
        client = OpenSearchConfig.connect(System.getenv("OPENSEARCH_TEST_URI"), "", "", false);
        client.indices().delete(d -> d.index(ListingIndex.NAME).ignoreUnavailable(true));
        index = new ListingIndex(client);
        search = new SearchService(client);

        assertTrue(index.createIfMissing());
        assertFalse(index.createIfMissing());

        put("bike", "Bicicletă de oraș", "Cadru aluminiu", 50_000, "sport", "Cluj", 46.77, 23.59);
        put("bike2", "Biciclete copii", "Roți de 20", 30_000, "sport", "Iași", 47.16, 27.59);
        put("phone", "Telefon Samsung Galaxy", "Cu husă de bicicletă", 90_000, "electronice", "Cluj", 46.77, 23.59);
        var expired = listing("old", "Bicicletă veche", "", 100, "sport", "Cluj", 46.77, 23.59);
        expired.put("expires_at", NOW.minusSeconds(60).toString());
        index.put("old", expired, NOW);
        client.indices().refresh(r -> r.index(ListingIndex.NAME));
    }

    @Test
    void ignoresDiacriticsInflectionAndTypos() throws IOException {
        assertEquals(List.of("bike", "bike2", "phone"), sorted(find("bicicleta")));
        assertEquals("phone", ids(find("bicicleta")).getLast(), "title matches rank first");
        assertEquals(List.of("phone"), ids(find("samsnug")));
        assertEquals(List.of(), ids(find("tractor")));
    }

    @Test
    void filtersByPriceAndDistance() throws IOException {
        assertEquals(List.of("bike"), ids(search.search(new SearchRequest(null, null, null, null, "RON",
                40_000L, 60_000L, null, null, null, null, null, Sort.NEWEST, 1, 10))));
        assertEquals(List.of(), ids(search.search(new SearchRequest(null, null, null, null, "EUR",
                40_000L, 60_000L, null, null, null, null, null, Sort.NEWEST, 1, 10))));
        assertEquals(List.of("bike2"), ids(search.search(new SearchRequest(null, null, null, null, null,
                null, null, null, null, 47.2, 27.6, 30.0, Sort.NEWEST, 1, 10))));
    }

    @Test
    void facetsShowWhatOtherChoicesWouldYield() throws IOException {
        var result = search.search(new SearchRequest(null, "sport", null, null, null, null, null,
                "Cluj", null, null, null, null, Sort.PRICE_ASC, 1, 10));

        assertEquals(List.of("bike"), ids(result));
        assertEquals(1, result.total());
        assertEquals(List.of(new Facet("Cluj", 1), new Facet("Iași", 1)), result.facets().get("county"));
        assertEquals(List.of(new Facet("electronice", 1), new Facet("sport", 1)),
                result.facets().get("category"));
        assertFalse(result.data().getFirst().containsKey("geo"));
        assertEquals("Cadru aluminiu", result.data().getFirst().get("description"));
    }

    @Test
    void pagesAndSorts() throws IOException {
        var page = search.search(new SearchRequest(null, null, null, null, null, null, null, null, null,
                null, null, null, Sort.PRICE_DESC, 2, 2));
        assertEquals(List.of("bike2"), ids(page));
        assertEquals(3, page.total());
        assertFalse(page.hasNext());
    }

    @Test
    void suggestsTitles() throws IOException {
        assertEquals(List.of("Telefon Samsung Galaxy"), search.suggest("telefon sam"));
        assertEquals(List.of(), search.suggest("veche"), "expired listings are not suggested");
    }

    @Test
    void lateEventsCannotResurrectAListing() throws IOException {
        var ghost = listing("ghost", "Fantomă", "", 1, "animale", "Vaslui", 46.6, 27.7);
        index.remove("ghost", NOW);
        index.put("ghost", ghost, NOW.minusSeconds(5));
        client.indices().refresh(r -> r.index(ListingIndex.NAME));

        assertEquals(List.of(), ids(find("fantoma")));
    }

    private static SearchResult find(String text) throws IOException {
        return search.search(new SearchRequest(text, null, null, null, null, null, null, null, null,
                null, null, null, Sort.RELEVANCE, 1, 10));
    }

    private static List<String> ids(SearchResult result) {
        return result.data().stream().map(doc -> (String) doc.get("id")).toList();
    }

    private static List<String> sorted(SearchResult result) {
        return ids(result).stream().sorted().toList();
    }

    private static void put(String id, String title, String description, long price, String category,
                            String county, double lat, double lng) throws IOException {
        index.put(id, listing(id, title, description, price, category, county, lat, lng), NOW);
    }

    private static Map<String, Object> listing(String id, String title, String description, long price,
                                               String category, String county, double lat, double lng) {
        return new HashMap<>(Map.of(
                "id", id,
                "title", title,
                "description", description,
                "price", price,
                "currency", "RON",
                "category", category,
                "status", "active",
                "location", Map.of("city", county, "county", county, "lat", lat, "lng", lng),
                "created_at", NOW.toString(),
                "expires_at", NOW.plusSeconds(3600).toString()));
    }
}
