package com.polymarket.search.model;

/**
 * Search criteria, already validated. Names follow the query string, which is the
 * same as the one listing-service accepts.
 */
public record SearchRequest(
        String q,
        String category,
        String subcategory,
        String condition,
        String currency,
        Long minPrice,
        Long maxPrice,
        String county,
        String city,
        Double lat,
        Double lng,
        Double radiusKm,
        Sort sort,
        int page,
        int limit) {

    public enum Sort { RELEVANCE, NEWEST, PRICE_ASC, PRICE_DESC }
}
