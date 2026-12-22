package com.polymarket.search.service;

import com.polymarket.search.index.ListingIndex;
import com.polymarket.search.model.SearchRequest;
import com.polymarket.search.model.SearchResult;
import com.polymarket.search.model.SearchResult.Facet;
import lombok.RequiredArgsConstructor;
import org.opensearch.client.json.JsonData;
import org.opensearch.client.opensearch.OpenSearchClient;
import org.opensearch.client.opensearch._types.FieldValue;
import org.opensearch.client.opensearch._types.SortOrder;
import org.opensearch.client.opensearch._types.query_dsl.BoolQuery;
import org.opensearch.client.opensearch._types.query_dsl.Operator;
import org.opensearch.client.opensearch._types.query_dsl.Query;
import org.opensearch.client.opensearch._types.query_dsl.TextQueryType;
import org.opensearch.client.opensearch.core.SearchResponse;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class SearchService {

    private static final double DEFAULT_RADIUS_KM = 25;
    private static final int MAX_SUGGESTIONS = 8;
    private static final Map<String, String> FACET_FIELDS = Map.of(
            "category", "category",
            "subcategory", "subcategory",
            "county", "location.county",
            "condition", "condition");

    private final OpenSearchClient client;

    @SuppressWarnings({"unchecked", "rawtypes"})
    public SearchResult search(SearchRequest request) throws IOException {
        // Facet selections go into a post filter, and every facet is counted under
        // the selections made in the *other* facets. That way picking "Cluj" still
        // shows how many results the other counties have.
        var selected = new LinkedHashMap<String, Query>();
        select(selected, "category", request.category());
        select(selected, "subcategory", request.subcategory());
        select(selected, "county", request.county());
        select(selected, "condition", request.condition());

        SearchResponse<Map> response = client.search(s -> {
            s.index(ListingIndex.NAME)
                    .query(baseQuery(request))
                    .postFilter(allOf(List.copyOf(selected.values())))
                    .source(src -> src.filter(f -> f.excludes("geo")))
                    .trackTotalHits(t -> t.enabled(true))
                    .from((request.page() - 1) * request.limit())
                    .size(request.limit());
            FACET_FIELDS.forEach((facet, field) -> {
                var others = selected.entrySet().stream()
                        .filter(entry -> !entry.getKey().equals(facet))
                        .map(Map.Entry::getValue)
                        .toList();
                s.aggregations(facet, a -> a
                        .filter(allOf(others))
                        .aggregations("values", v -> v.terms(t -> t.field(field).size(50))));
            });
            switch (request.sort()) {
                case NEWEST -> s.sort(o -> o.field(f -> f.field("created_at").order(SortOrder.Desc)));
                case PRICE_ASC -> s.sort(o -> o.field(f -> f.field("price").order(SortOrder.Asc)));
                case PRICE_DESC -> s.sort(o -> o.field(f -> f.field("price").order(SortOrder.Desc)));
                case RELEVANCE -> {
                    s.sort(o -> o.score(sc -> sc.order(SortOrder.Desc)));
                    s.sort(o -> o.field(f -> f.field("created_at").order(SortOrder.Desc)));
                }
            }
            return s;
        }, Map.class);

        var data = new ArrayList<Map<String, Object>>();
        response.hits().hits().stream()
                .map(hit -> (Map<String, Object>) hit.source())
                .filter(Objects::nonNull)
                .forEach(data::add);

        var facets = new LinkedHashMap<String, List<Facet>>();
        FACET_FIELDS.keySet().stream().sorted().forEach(facet -> facets.put(facet,
                response.aggregations().get(facet).filter().aggregations().get("values").sterms()
                        .buckets().array().stream()
                        .map(bucket -> new Facet(bucket.key(), bucket.docCount()))
                        .toList()));

        long total = Objects.requireNonNull(response.hits().total()).value();
        boolean hasNext = (long) request.page() * request.limit() < total;
        return new SearchResult(data, total, request.page(), request.limit(), hasNext, facets);
    }

    /** Titles of live listings that complete what the user has typed so far. */
    @SuppressWarnings("rawtypes")
    public List<String> suggest(String text) throws IOException {
        SearchResponse<Map> response = client.search(s -> s
                .index(ListingIndex.NAME)
                .query(q -> q.bool(b -> b
                        .must(m -> m.multiMatch(mm -> mm
                                .query(text)
                                .type(TextQueryType.BoolPrefix)
                                .operator(Operator.And)
                                .fields("title.suggest", "title.suggest._2gram", "title.suggest._3gram")))
                        .filter(liveOnly())))
                .source(src -> src.filter(f -> f.includes("title")))
                .size(MAX_SUGGESTIONS * 3), Map.class);

        var seen = new LinkedHashMap<String, String>();
        response.hits().hits().stream()
                .map(hit -> hit.source() == null ? null : (String) hit.source().get("title"))
                .filter(Objects::nonNull)
                .forEach(title -> seen.putIfAbsent(title.toLowerCase(), title));
        return seen.values().stream().limit(MAX_SUGGESTIONS).toList();
    }

    private static Query baseQuery(SearchRequest request) {
        var bool = new BoolQuery.Builder().filter(liveOnly());

        if (request.q() != null) {
            bool.must(m -> m.bool(any -> any
                    .should(o -> o.multiMatch(mm -> mm
                            .query(request.q())
                            .fields("title^4", "title.plain^4", "description")
                            .type(TextQueryType.BestFields)
                            .operator(Operator.And)))
                    // Typos are forgiven, but exact matches rank first.
                    .should(o -> o.match(mt -> mt
                            .field("title.plain")
                            .query(FieldValue.of(request.q()))
                            .operator(Operator.And)
                            .fuzziness("AUTO")
                            .prefixLength(1)
                            .boost(0.5f)))
                    .minimumShouldMatch("1")));
        }
        if (request.city() != null) {
            bool.filter(term("location.city", request.city()));
        }
        if (request.minPrice() != null || request.maxPrice() != null) {
            bool.filter(f -> f.range(r -> {
                r.field("price");
                if (request.minPrice() != null) {
                    r.gte(JsonData.of(request.minPrice()));
                }
                if (request.maxPrice() != null) {
                    r.lte(JsonData.of(request.maxPrice()));
                }
                return r;
            }));
        }
        if (request.currency() != null) {
            bool.filter(term("currency", request.currency()));
        }
        if (request.lat() != null && request.lng() != null) {
            var radius = request.radiusKm() == null ? DEFAULT_RADIUS_KM : request.radiusKm();
            bool.filter(f -> f.geoDistance(g -> g
                    .field("geo")
                    .location(l -> l.latlon(p -> p.lat(request.lat()).lon(request.lng())))
                    .distance(radius + "km")));
        }
        return bool.build().toQuery();
    }

    private static List<Query> liveOnly() {
        return List.of(
                term("status", "active"),
                Query.of(q -> q.range(r -> r.field("expires_at").gt(JsonData.of("now")))));
    }

    private static void select(Map<String, Query> selected, String facet, String value) {
        if (value != null) {
            selected.put(facet, term(FACET_FIELDS.get(facet), value));
        }
    }

    private static Query term(String field, String value) {
        return Query.of(q -> q.term(t -> t.field(field).value(FieldValue.of(value))));
    }

    private static Query allOf(List<Query> filters) {
        return filters.isEmpty()
                ? Query.of(q -> q.matchAll(m -> m))
                : Query.of(q -> q.bool(b -> b.filter(filters)));
    }
}
