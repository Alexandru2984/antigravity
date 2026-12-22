<?php

namespace App\Http;

use App\Http\Middleware\RequireUser;
use Illuminate\Foundation\Http\Kernel as HttpKernel;
use Illuminate\Foundation\Http\Middleware\TrimStrings;

class Kernel extends HttpKernel
{
    protected $middleware = [TrimStrings::class];

    protected $middlewareAliases = ['user' => RequireUser::class];
}
