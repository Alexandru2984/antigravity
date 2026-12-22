package com.polymarket.search;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;

import static org.junit.jupiter.api.Assertions.assertFalse;

/** The service has to start before Kafka, OpenSearch and listing-service do. */
@SpringBootTest(properties = {
        "internal-service-token=test",
        "opensearch.uri=http://127.0.0.1:1",
        "listing-service.url=http://127.0.0.1:1",
        "spring.kafka.bootstrap-servers=127.0.0.1:1",
})
class ApplicationStartTest {

    @Autowired
    private KafkaListenerEndpointRegistry listeners;

    @Test
    void startsWithListenersThatWaitForTheIndex() {
        assertFalse(listeners.getListenerContainers().isEmpty());
        listeners.getListenerContainers().forEach(container -> assertFalse(container.isRunning()));
    }
}
