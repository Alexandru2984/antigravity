<?php

namespace App\Exceptions;

use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/** Answers every error as JSON, without internal details. */
class Handler extends ExceptionHandler
{
    public function render($request, Throwable $e): JsonResponse
    {
        if ($e instanceof ValidationException) {
            return response()->json([
                'error' => 'validation_failed',
                'message' => $e->getMessage(),
                'details' => $e->errors(),
            ], 422);
        }

        // Turns a missing model into a 404, among others.
        $e = $this->prepareException($e);
        $status = $e instanceof HttpExceptionInterface ? $e->getStatusCode() : 500;
        $reason = Response::$statusTexts[$status] ?? 'Error';

        return response()->json([
            'error' => Str::snake(strtolower($reason)),
            'message' => $status >= 500 || $status === 404 ? $reason : ($e->getMessage() ?: $reason),
        ], $status);
    }
}
