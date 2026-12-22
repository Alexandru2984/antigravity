package com.polymarket.search.kafka;

import com.polymarket.search.index.ListingIndex;
import com.polymarket.search.kafka.ListingIndexingConsumer.MalformedEventException;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

class ListingIndexingConsumerTest {

    private static final String TS = "2026-01-02T03:04:05Z";

    private final ListingIndex index = mock(ListingIndex.class);
    private final ListingIndexingConsumer consumer = new ListingIndexingConsumer(index, new ObjectMapper());

    @ParameterizedTest
    @ValueSource(strings = {ListingIndexingConsumer.CREATED, ListingIndexingConsumer.UPDATED})
    void indexesLiveListings(String topic) throws IOException {
        consumer.onListingEvent(event(topic, "{\"id\":\"l1\",\"title\":\"Camera\",\"ts\":\"" + TS + "\"}"));

        verify(index).put("l1", Map.of("id", "l1", "title", "Camera", "ts", TS), Instant.parse(TS));
    }

    @ParameterizedTest
    @ValueSource(strings = {ListingIndexingConsumer.SOLD, ListingIndexingConsumer.DELETED})
    void removesListingsThatLeftTheMarket(String topic) throws IOException {
        consumer.onListingEvent(event(topic, "{\"id\":\"l2\",\"ts\":\"" + TS + "\"}"));

        verify(index).remove("l2", Instant.parse(TS));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "nope", "[]", "{}", "{\"id\":\"l1\"}", "{\"ts\":\"" + TS + "\"}"})
    void rejectsMalformedEvents(String payload) {
        assertThrows(MalformedEventException.class,
                () -> consumer.onListingEvent(event(ListingIndexingConsumer.CREATED, payload)));
        verifyNoInteractions(index);
    }

    @Test
    void surfacesOutagesSoThatKafkaRetries() throws IOException {
        doThrow(new IOException("down")).when(index).remove(eq("l1"), any());

        assertThrows(IOException.class, () -> consumer.onListingEvent(
                event(ListingIndexingConsumer.SOLD, "{\"id\":\"l1\",\"ts\":\"" + TS + "\"}")));
    }

    private static ConsumerRecord<String, String> event(String topic, String payload) {
        return new ConsumerRecord<>(topic, 0, 0, "key", payload);
    }
}
