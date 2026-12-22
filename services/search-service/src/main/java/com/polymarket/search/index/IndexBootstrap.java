package com.polymarket.search.index;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Creates the index, fills a new one from listing-service, and only then lets the
 * Kafka listeners run. Runs in the background so that the service can start (and
 * answer health checks) before its dependencies do.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class IndexBootstrap {

    private static final Duration RETRY_DELAY = Duration.ofSeconds(5);
    private static final ParameterizedTypeReference<Map<String, Object>> JSON_OBJECT =
            new ParameterizedTypeReference<>() {};

    private final ListingIndex index;
    private final KafkaListenerEndpointRegistry listeners;

    @Value("${listing-service.url}")
    private String listingServiceUrl;

    @Value("${internal-service-token}")
    private String internalServiceToken;

    private boolean needsBackfill;

    @EventListener(ApplicationReadyEvent.class)
    void start() {
        Thread.ofVirtual().name("index-bootstrap").start(this::prepare);
    }

    private void prepare() {
        while (true) {
            try {
                needsBackfill |= index.createIfMissing();
                if (needsBackfill) {
                    log.info("Indexed {} existing listings", backfill());
                    needsBackfill = false;
                }
                listeners.start();
                return;
            } catch (Exception e) {
                log.warn("Search index is not ready yet: {}", e.getMessage());
            }
            try {
                Thread.sleep(RETRY_DELAY);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private int backfill() throws IOException {
        var http = RestClient.builder()
                .baseUrl(listingServiceUrl)
                .defaultHeader("x-internal-service-token", internalServiceToken)
                .build();
        int count = 0;
        String after = null;
        do {
            var cursor = after;
            var page = http.get()
                    .uri(uri -> {
                        uri.path("/internal/listings");
                        if (cursor != null) {
                            uri.queryParam("after", cursor);
                        }
                        return uri.build();
                    })
                    .retrieve()
                    .body(JSON_OBJECT);
            for (var listing : listings(page)) {
                index.put((String) listing.get("id"), listing,
                        Instant.parse((String) listing.get("updated_at")));
                count++;
            }
            after = page == null ? null : (String) page.get("next");
        } while (after != null);
        return count;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> listings(Map<String, Object> page) {
        return page == null ? List.of() : (List<Map<String, Object>>) page.get("data");
    }
}
