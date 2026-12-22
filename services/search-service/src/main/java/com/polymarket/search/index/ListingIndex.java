package com.polymarket.search.index;

import lombok.RequiredArgsConstructor;
import org.opensearch.client.opensearch.OpenSearchClient;
import org.opensearch.client.opensearch._types.VersionType;
import org.opensearch.client.opensearch.generic.Body;
import org.opensearch.client.opensearch.generic.Requests;
import org.opensearch.client.transport.httpclient5.ResponseException;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/** Writes to the index of live listings. */
@Component
@RequiredArgsConstructor
public class ListingIndex {

    /** Bump the suffix whenever listings-index.json changes; the index is rebuilt. */
    public static final String NAME = "listings-v1";

    private final OpenSearchClient client;

    /** Returns true if the index had to be created and is therefore empty. */
    public boolean createIfMissing() throws IOException {
        if (client.indices().exists(e -> e.index(NAME)).value()) {
            return false;
        }
        var definition = new ClassPathResource("listings-index.json")
                .getContentAsString(StandardCharsets.UTF_8);
        try (var response = client.generic().execute(Requests.builder()
                .endpoint(NAME)
                .method("PUT")
                .body(Body.from(definition.getBytes(StandardCharsets.UTF_8), "application/json"))
                .build())) {
            if (response.getStatus() != 200) {
                throw new IOException("index creation failed with HTTP " + response.getStatus());
            }
        }
        return true;
    }

    /**
     * Stores a listing as of {@code version}. Created, updated and deleted events
     * travel on different topics and may overtake each other, so writes carry the
     * time of the change and older ones lose.
     */
    public void put(String id, Map<String, Object> listing, Instant version) throws IOException {
        var document = new HashMap<>(listing);
        document.remove("event");
        document.remove("ts");
        if (listing.get("location") instanceof Map<?, ?> location
                && location.get("lat") instanceof Number lat
                && location.get("lng") instanceof Number lng) {
            document.put("geo", Map.of("lat", lat, "lon", lng));
        }
        ignoringStaleWrites(() -> client.index(i -> i
                .index(NAME)
                .id(id)
                .versionType(VersionType.ExternalGte)
                .version(version.toEpochMilli())
                .document(document)));
    }

    public void remove(String id, Instant version) throws IOException {
        ignoringStaleWrites(() -> client.delete(d -> d
                .index(NAME)
                .id(id)
                .versionType(VersionType.ExternalGte)
                .version(version.toEpochMilli())));
    }

    private interface Write {
        void run() throws IOException;
    }

    private static void ignoringStaleWrites(Write write) throws IOException {
        try {
            write.run();
        } catch (ResponseException e) {
            // The transport reports the conflict itself, not as OpenSearchException.
            if (e.status() != 409) {
                throw e;
            }
        }
    }
}
