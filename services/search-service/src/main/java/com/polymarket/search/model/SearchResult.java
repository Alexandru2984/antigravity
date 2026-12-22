package com.polymarket.search.model;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.List;
import java.util.Map;

public record SearchResult(
        List<Map<String, Object>> data,
        long total,
        int page,
        int limit,
        @JsonProperty("has_next") boolean hasNext,
        Map<String, List<Facet>> facets) {

    public record Facet(String value, long count) {}
}
