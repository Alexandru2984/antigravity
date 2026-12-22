<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('reviews', function (Blueprint $table): void {
            // First, so that existing duplicates stop the migration before it changes anything.
            $table->unique(['listing_id', 'reviewer_id']);
            // Reviews written before this could not be traced to a seller.
            $table->string('seller_id', 36)->default('')->index();
            $table->string('listing_title')->nullable();
            $table->dropColumn(['title', 'is_verified_purchase']);
        });
        Schema::table('review_replies', function (Blueprint $table): void {
            $table->unique('review_id');
        });
    }

    public function down(): void
    {
        Schema::table('review_replies', function (Blueprint $table): void {
            $table->dropUnique(['review_id']);
        });
        Schema::table('reviews', function (Blueprint $table): void {
            $table->string('title')->nullable();
            $table->boolean('is_verified_purchase')->default(false);
            $table->dropUnique(['listing_id', 'reviewer_id']);
            $table->dropIndex(['seller_id']);
            $table->dropColumn(['seller_id', 'listing_title']);
        });
    }
};
