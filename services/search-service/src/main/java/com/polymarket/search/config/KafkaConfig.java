package com.polymarket.search.config;

import com.polymarket.search.kafka.ListingIndexingConsumer.MalformedEventException;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

@Configuration
public class KafkaConfig {

    /**
     * Keeps retrying while OpenSearch is down, because skipping an event would
     * leave the index wrong for good. Malformed events are logged and skipped.
     */
    @Bean
    DefaultErrorHandler kafkaErrorHandler() {
        var handler = new DefaultErrorHandler(new FixedBackOff(5_000, FixedBackOff.UNLIMITED_ATTEMPTS));
        handler.addNotRetryableExceptions(MalformedEventException.class);
        return handler;
    }
}
