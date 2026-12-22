<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;

class Listings
{
    /**
     * What listing-service knows about a buyer and a listing, or null if there
     * is no such listing.
     *
     * @return array{seller_id: string, title: string, agreed: bool}|null
     */
    public function deal(string $listingId, string $buyerId): ?array
    {
        if (preg_match('/\A[0-9a-f]{24}\z/', $listingId) !== 1) {
            return null;
        }

        $response = Http::baseUrl(config('services.listing_url'))
            ->withHeader('X-Internal-Service-Token', config('services.internal_token'))
            ->timeout(5)
            ->get("/internal/listings/{$listingId}/deal", ['buyer' => $buyerId]);

        return $response->notFound() ? null : $response->throw()->json();
    }
}
