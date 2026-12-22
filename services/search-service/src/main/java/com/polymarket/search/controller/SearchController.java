package com.polymarket.search.controller;

import com.polymarket.search.model.SearchRequest;
import com.polymarket.search.model.SearchRequest.Sort;
import com.polymarket.search.model.SearchResult;
import com.polymarket.search.service.SearchService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.opensearch.client.opensearch._types.OpenSearchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/search")
@RequiredArgsConstructor
@Slf4j
public class SearchController {

    private static final int MAX_LIMIT = 100;
    /** OpenSearch refuses to page past this many hits. */
    private static final int MAX_WINDOW = 10_000;
    private static final int MAX_TEXT = 200;
    private static final Set<String> CURRENCIES = Set.of("RON", "EUR", "USD");

    private final SearchService searchService;

    @GetMapping
    public SearchResult search(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String subcategory,
            @RequestParam(required = false) String condition,
            @RequestParam(required = false) String currency,
            @RequestParam(name = "min_price", required = false) Long minPrice,
            @RequestParam(name = "max_price", required = false) Long maxPrice,
            @RequestParam(required = false) String county,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) Double lat,
            @RequestParam(required = false) Double lng,
            @RequestParam(name = "radius_km", required = false) Double radiusKm,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "24") int limit) throws IOException {
        require(page >= 1, "page must be at least 1");
        require(limit >= 1 && limit <= MAX_LIMIT, "limit must be between 1 and " + MAX_LIMIT);
        require((long) page * limit <= MAX_WINDOW, "page is too deep, narrow the search instead");
        require(minPrice == null || minPrice >= 0, "min_price must not be negative");
        require(maxPrice == null || maxPrice >= 0, "max_price must not be negative");
        require(minPrice == null || maxPrice == null || minPrice <= maxPrice,
                "min_price must not exceed max_price");
        require((lat == null) == (lng == null), "lat and lng must be given together");
        require(lat == null || Math.abs(lat) <= 90, "lat is out of range");
        require(lng == null || Math.abs(lng) <= 180, "lng is out of range");
        require(radiusKm == null || (radiusKm >= 1 && radiusKm <= 500),
                "radius_km must be between 1 and 500");

        // 500 lei and 500 euro are not the same bound, so a price implies a currency.
        var priceCurrency = clean(currency);
        if (priceCurrency == null && (minPrice != null || maxPrice != null)) {
            priceCurrency = "RON";
        }
        require(priceCurrency == null || CURRENCIES.contains(priceCurrency), "unknown currency");

        var text = clean(q);
        return searchService.search(new SearchRequest(text, clean(category), clean(subcategory),
                clean(condition), priceCurrency, minPrice, maxPrice, clean(county), clean(city),
                lat, lng, radiusKm, sort(clean(sort), text), page, limit));
    }

    @GetMapping("/suggest")
    public Map<String, List<String>> suggest(@RequestParam String q) throws IOException {
        var text = clean(q);
        var suggestions = text == null || text.length() < 2
                ? List.<String>of()
                : searchService.suggest(text);
        return Map.of("data", suggestions);
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok");
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> onBadRequest(ResponseStatusException e) {
        return error(e.getStatusCode().value(), e.getReason());
    }

    @ExceptionHandler({IOException.class, OpenSearchException.class})
    ResponseEntity<Map<String, String>> onUnavailable(Exception e) {
        log.error("Search failed", e);
        return error(HttpStatus.SERVICE_UNAVAILABLE.value(), "Search is temporarily unavailable");
    }

    private static ResponseEntity<Map<String, String>> error(int status, String message) {
        return ResponseEntity.status(status).body(Map.of("error", message, "message", message));
    }

    private static Sort sort(String name, String text) {
        if (name == null) {
            return text == null ? Sort.NEWEST : Sort.RELEVANCE;
        }
        try {
            return Sort.valueOf(name.toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unknown sort order");
        }
    }

    private static String clean(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        var trimmed = value.strip();
        return trimmed.length() <= MAX_TEXT ? trimmed : trimmed.substring(0, MAX_TEXT);
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
    }
}
