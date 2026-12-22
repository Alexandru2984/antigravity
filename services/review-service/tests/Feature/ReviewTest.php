<?php

namespace Tests\Feature;

use App\Models\Review;
use App\Services\Events;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ReviewTest extends TestCase
{
    use RefreshDatabase;

    private const LISTING = 'aaaaaaaaaaaaaaaaaaaaaaaa';

    private string $buyer;

    private string $seller;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buyer = (string) Str::uuid();
        $this->seller = (string) Str::uuid();
        $this->mock(Events::class)->shouldReceive('reviewCreated')->byDefault();
        Http::preventStrayRequests();
    }

    private function deal(bool $agreed = true): void
    {
        Http::fake(['listing.test/*' => Http::response([
            'seller_id' => $this->seller, 'title' => 'Bicicletă', 'agreed' => $agreed,
        ])]);
    }

    private function send(?string $user, string $method, string $path, array $body = [], string $roles = 'user'): TestResponse
    {
        $headers = $user === null ? [] : [
            'X-Internal-Service-Token' => 'test-internal-token',
            'X-User-Id' => $user,
            'X-User-Roles' => $roles,
        ];

        return $this->json($method, '/api/reviews'.$path, $body, $headers);
    }

    private function review(?string $user = null, array $patch = []): TestResponse
    {
        return $this->send($user ?? $this->buyer, 'POST', '', [
            'listing_id' => self::LISTING, 'rating' => 5, 'body' => '  Vânzător serios, recomand!  ', ...$patch,
        ]);
    }

    private function stored(int $rating = 4, ?string $reviewer = null, string $listing = self::LISTING): Review
    {
        return Review::create([
            'listing_id' => $listing, 'listing_title' => 'Bicicletă', 'seller_id' => $this->seller,
            'reviewer_id' => $reviewer ?? $this->buyer, 'rating' => $rating, 'body' => 'Totul a fost bine.',
        ]);
    }

    public function test_a_buyer_reviews_the_seller_of_an_agreed_deal(): void
    {
        $this->deal();
        $this->mock(Events::class)->shouldReceive('reviewCreated')->once();

        $this->review()->assertCreated()->assertJson([
            'listing_id' => self::LISTING,
            'listing_title' => 'Bicicletă',
            'seller_id' => $this->seller,
            'reviewer_id' => $this->buyer,
            'rating' => 5,
            'body' => 'Vânzător serios, recomand!',
            'reply' => null,
        ]);
        Http::assertSent(fn ($request) => $request->hasHeader('X-Internal-Service-Token', 'test-internal-token')
            && str_contains($request->url(), '/internal/listings/'.self::LISTING."/deal?buyer={$this->buyer}"));

        $this->review()->assertConflict();
        $this->assertDatabaseCount('reviews', 1);
    }

    public function test_the_seller_is_never_taken_from_the_client(): void
    {
        $this->deal();
        $this->review(patch: ['seller_id' => (string) Str::uuid(), 'reviewer_id' => (string) Str::uuid()])
            ->assertCreated()
            ->assertJson(['seller_id' => $this->seller, 'reviewer_id' => $this->buyer]);
    }

    public function test_strangers_and_sellers_cannot_review(): void
    {
        $this->deal(agreed: false);
        $this->review()->assertForbidden();

        $this->deal();
        $this->review($this->seller)->assertForbidden();
        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_unknown_listings_and_outages(): void
    {
        Http::fake(['listing.test/*' => Http::sequence()->push([], 404)->push([], 500)]);
        $this->review()->assertNotFound();
        $this->review()->assertStatus(503);
        $this->review(patch: ['listing_id' => '../../mine'])->assertNotFound();
        Http::assertSentCount(2);
    }

    public function test_an_unreachable_listing_service_is_not_a_crash(): void
    {
        Http::fake(fn () => throw new ConnectionException('secret-host refused'));
        $this->review()->assertStatus(503)->assertDontSee('secret-host');
    }

    public function test_requests_that_did_not_come_through_the_gateway_are_refused(): void
    {
        $this->review('')->assertUnauthorized();
        $this->send(null, 'POST', '')->assertUnauthorized();
        $this->postJson('/api/reviews', [], [
            'X-User-Id' => $this->buyer, 'X-Internal-Service-Token' => 'guess',
        ])->assertUnauthorized();
    }

    public function test_input_is_validated(): void
    {
        foreach ([['rating' => 0], ['rating' => 6], ['rating' => 'x'], ['body' => 'scurt'],
            ['body' => str_repeat('a', 2001)], ['body' => ['a']], ['listing_id' => null]] as $patch) {
            $this->review(patch: $patch)->assertStatus(422)->assertJsonStructure(['error', 'message', 'details']);
        }
    }

    public function test_only_the_author_edits_and_only_the_author_or_an_admin_deletes(): void
    {
        $review = $this->stored();
        $stranger = (string) Str::uuid();

        $this->send($stranger, 'PUT', "/{$review->id}", ['rating' => 1])->assertForbidden();
        $this->send($this->seller, 'DELETE', "/{$review->id}")->assertForbidden();
        $this->send($this->buyer, 'PUT', "/{$review->id}", ['rating' => 2, 'seller_id' => $stranger])
            ->assertOk()->assertJson(['rating' => 2, 'seller_id' => $this->seller]);
        $this->send($this->buyer, 'PUT', "/{$review->id}", ['body' => null])->assertStatus(422);

        $this->send($stranger, 'DELETE', "/{$review->id}", roles: 'user,admin')->assertNoContent();
        $this->send(null, 'GET', "/{$review->id}")->assertNotFound();
    }

    public function test_the_seller_can_answer_once_and_edit_the_answer(): void
    {
        $review = $this->stored();
        $this->send($this->buyer, 'POST', "/{$review->id}/reply", ['body' => 'Eu'])->assertForbidden();
        $this->send($this->seller, 'POST', "/{$review->id}/reply", ['body' => 'Mulțumesc!'])->assertOk();
        $this->send($this->seller, 'POST', "/{$review->id}/reply", ['body' => 'Mulțumesc mult!'])
            ->assertOk()->assertJsonPath('reply.body', 'Mulțumesc mult!');
        $this->assertDatabaseCount('review_replies', 1);
    }

    public function test_pages_carry_a_summary(): void
    {
        foreach ([5, 5, 4, 1] as $i => $rating) {
            $this->stored($rating, (string) Str::uuid(), $i === 0 ? str_repeat('b', 24) : self::LISTING);
        }

        $this->send(null, 'GET', "/seller/{$this->seller}")->assertOk()
            ->assertJsonCount(4, 'data')
            ->assertJson(['total' => 4, 'page' => 1, 'has_next' => false, 'summary' => [
                'average' => 3.75, 'count' => 4, 'distribution' => [1 => 1, 2 => 0, 3 => 0, 4 => 1, 5 => 2],
            ]]);
        $this->send(null, 'GET', '/listing/'.self::LISTING.'?page=9')->assertOk()
            ->assertJsonCount(0, 'data')->assertJsonPath('total', 3);
        $this->send(null, 'GET', '/seller/'.Str::uuid())->assertOk()
            ->assertJsonPath('summary.average', null);
    }

    public function test_health_and_unknown_routes(): void
    {
        $this->getJson('/api/health')->assertOk();
        $this->getJson('/api/health/ready')->assertOk();
        $this->get('/api/reviews/not-a-uuid')->assertNotFound()->assertJson(['error' => 'not_found']);
    }
}
