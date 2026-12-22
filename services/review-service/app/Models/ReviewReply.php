<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ReviewReply extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['review_id', 'seller_id', 'body'];
}
