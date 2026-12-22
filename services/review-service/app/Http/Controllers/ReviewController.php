<?php

namespace App\Http\Controllers;

use App\Http\Resources\ReviewResource;
use App\Models\Review;
use App\Services\Events;
use App\Services\Listings;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Buyers rate a seller once per listing, and only after the seller has agreed to
 * sell to them, so ratings cannot be inflated or sabotaged by strangers.
 */
class ReviewController
{
    private const PER_PAGE = 20;

    public function byListing(Request $request, string $listingId): JsonResponse
    {
        return $this->page($request, Review::where('listing_id', $listingId));
    }

    public function bySeller(Request $request, string $sellerId): JsonResponse
    {
        return $this->page($request, Review::where('seller_id', strtolower($sellerId)));
    }

    public function show(string $id): ReviewResource
    {
        return new ReviewResource(Review::with('reply')->findOrFail($id));
    }

    public function store(Request $request, Listings $listings, Events $events): JsonResponse
    {
        $input = $request->validate([
            'listing_id' => 'required|string',
            'rating' => 'required|integer|between:1,5',
            'body' => 'required|string|min:10|max:2000',
        ]);
        $userId = $request->attributes->get('user_id');

        try {
            $deal = $listings->deal($input['listing_id'], $userId);
        } catch (ConnectionException|RequestException $e) {
            report($e);
            abort(503);
        }
        abort_if($deal === null, 404);
        abort_if(! $deal['agreed'] || $deal['seller_id'] === $userId, 403,
            'Only buyers whose offer was accepted can leave a review');

        try {
            $review = Review::create([
                ...$input,
                'listing_title' => $deal['title'],
                'seller_id' => $deal['seller_id'],
                'reviewer_id' => $userId,
            ]);
        } catch (UniqueConstraintViolationException) {
            abort(409, 'You have already reviewed this listing');
        }
        $events->reviewCreated($review);

        return (new ReviewResource($review))->response()->setStatusCode(201);
    }

    public function update(Request $request, string $id): ReviewResource
    {
        $review = Review::with('reply')->findOrFail($id);
        abort_unless($review->reviewer_id === $request->attributes->get('user_id'), 403);

        $review->update($request->validate([
            'rating' => 'sometimes|required|integer|between:1,5',
            'body' => 'sometimes|required|string|min:10|max:2000',
        ]));

        return new ReviewResource($review);
    }

    public function destroy(Request $request, string $id): Response
    {
        $review = Review::findOrFail($id);
        $isAuthor = $review->reviewer_id === $request->attributes->get('user_id');
        abort_unless($isAuthor || $request->attributes->get('is_admin'), 403);
        $review->delete();

        return response()->noContent();
    }

    /** Creates or replaces the seller's public answer. */
    public function reply(Request $request, string $id): ReviewResource
    {
        $review = Review::findOrFail($id);
        $userId = $request->attributes->get('user_id');
        abort_unless($review->seller_id === $userId, 403);

        $input = $request->validate(['body' => 'required|string|min:2|max:1000']);
        $review->reply()->updateOrCreate([], [...$input, 'seller_id' => $userId]);

        return new ReviewResource($review->load('reply'));
    }

    /** @param Builder<Review> $reviews */
    private function page(Request $request, Builder $reviews): JsonResponse
    {
        $page = min(max((int) $request->query('page', '1'), 1), 1000);
        $distribution = $reviews->clone()
            ->selectRaw('rating, COUNT(*) AS total')
            ->groupBy('rating')
            ->pluck('total', 'rating');
        $total = (int) $distribution->sum();
        $stars = $distribution->reduce(fn (int $sum, $n, $rating) => $sum + $n * $rating, 0);

        $data = $reviews->with('reply')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->forPage($page, self::PER_PAGE)
            ->get();

        return response()->json([
            'data' => ReviewResource::collection($data),
            'total' => $total,
            'page' => $page,
            'limit' => self::PER_PAGE,
            'has_next' => $page * self::PER_PAGE < $total,
            'summary' => [
                'average' => $total > 0 ? round($stars / $total, 2) : null,
                'count' => $total,
                'distribution' => collect(range(1, 5))
                    ->mapWithKeys(fn (int $rating) => [$rating => (int) ($distribution[$rating] ?? 0)]),
            ],
        ]);
    }
}
