<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Review extends Model
{
    use HasUuids;

    protected $fillable = [
        'listing_id', 'listing_title', 'seller_id', 'reviewer_id', 'rating', 'body',
    ];

    protected $casts = ['rating' => 'integer'];

    public function reply(): HasOne
    {
        return $this->hasOne(ReviewReply::class);
    }
}
