<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Trusts the identity set by the gateway, which proves itself with the shared
 * X-Internal-Service-Token.
 */
class RequireUser
{
    public function handle(Request $request, Closure $next): mixed
    {
        $expected = (string) config('services.internal_token');
        if ($expected === '') {
            throw new RuntimeException('INTERNAL_SERVICE_TOKEN is not configured');
        }

        $userId = strtolower((string) $request->header('X-User-Id'));
        if (! hash_equals($expected, (string) $request->header('X-Internal-Service-Token'))
            || ! Str::isUuid($userId)) {
            abort(401, 'Authentication required');
        }

        $roles = array_map(trim(...), explode(',', (string) $request->header('X-User-Roles')));
        $request->attributes->set('user_id', $userId);
        $request->attributes->set('is_admin', in_array('admin', $roles, true));

        return $next($request);
    }
}
