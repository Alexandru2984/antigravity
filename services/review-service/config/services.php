<?php

return [
    'internal_token' => env('INTERNAL_SERVICE_TOKEN'),
    'listing_url' => env('LISTING_SERVICE_URL', 'http://localhost:4002'),
    'kafka_brokers' => env('KAFKA_BROKERS'),
];
