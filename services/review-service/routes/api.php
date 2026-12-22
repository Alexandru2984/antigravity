<?php

use App\Http\Controllers\ReviewController;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json(['status' => 'ok', 'service' => 'review-service']));
Route::get('/health/ready', function () {
    DB::select('SELECT 1');

    return response()->json(['status' => 'ok']);
});

Route::prefix('reviews')->controller(ReviewController::class)->group(function () {
    Route::get('/listing/{listingId}', 'byListing');
    Route::get('/seller/{sellerId}', 'bySeller');
    Route::get('/{id}', 'show')->whereUuid('id');

    Route::middleware('user')->group(function () {
        Route::post('/', 'store');
        Route::put('/{id}', 'update')->whereUuid('id');
        Route::delete('/{id}', 'destroy')->whereUuid('id');
        Route::post('/{id}/reply', 'reply')->whereUuid('id');
    });
});
