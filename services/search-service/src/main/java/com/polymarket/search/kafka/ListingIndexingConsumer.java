package com.polymarket.search.kafka;

import com.polymarket.search.index.ListingIndex;
import lombok.RequiredArgsConstructor;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.DateTimeException;
import java.time.Instant;
import java.util.Map;

/** Keeps the index in step with listing-service. */
@Component
@RequiredArgsConstructor
public class ListingIndexingConsumer {

    static final String CREATED = "polymarket.listings.created";
    static final String UPDATED = "polymarket.listings.updated";
    static final String DELETED = "polymarket.listings.deleted";
    static final String SOLD = "polymarket.listings.sold";

    private static final TypeReference<Map<String, Object>> JSON_OBJECT = new TypeReference<>() {};

    private final ListingIndex index;
    private final ObjectMapper objectMapper;

    /** Thrown for events that will never succeed; see KafkaConfig. */
    public static class MalformedEventException extends RuntimeException {
        MalformedEventException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    @KafkaListener(topics = {CREATED, UPDATED, DELETED, SOLD})
    public void onListingEvent(ConsumerRecord<String, String> record) throws IOException {
        Map<String, Object> listing;
        Instant changedAt;
        try {
            listing = objectMapper.readValue(record.value(), JSON_OBJECT);
            changedAt = Instant.parse(String.valueOf(listing.get("ts")));
        } catch (JacksonException | DateTimeException | IllegalArgumentException e) {
            throw new MalformedEventException("unreadable listing event", e);
        }
        if (!(listing.get("id") instanceof String id) || id.isBlank()) {
            throw new MalformedEventException("listing event without an id", null);
        }

        switch (record.topic()) {
            case CREATED, UPDATED -> index.put(id, listing, changedAt);
            default -> index.remove(id, changedAt);
        }
    }
}
