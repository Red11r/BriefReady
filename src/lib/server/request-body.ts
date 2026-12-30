import { NextResponse } from 'next/server';
import type { z } from 'zod';
import type { ApiError } from '../contracts';
import { extractClientIp, type RateLimiter } from './rate-limit';

export const MAX_REQUEST_BODY_BYTES = 128 * 1024;

export function jsonErrorResponse(
  status: number,
  body: ApiError,
  headers?: HeadersInit,
): NextResponse<ApiError> {
  return NextResponse.json(body, { status, headers });
}

/**
 * Read a request body without buffering more than the configured byte limit.
 * Returns null when the stream exceeds the limit.
 */
export async function readBoundedRequestBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string | null> {
  if (!body) return '';

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - length) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(combined);
}

export async function parseBoundedJsonRequest<T>(options: {
  request: Request;
  schema: z.ZodType<T>;
  phase: ApiError['phase'];
  rateLimiter: RateLimiter;
  rateLimitMessage: string;
  invalidRequestMessage: string;
  maxBytes?: number;
}): Promise<
  | { ok: true; data: T }
  | { ok: false; response: NextResponse<ApiError> }
> {
  const {
    request,
    schema,
    phase,
    rateLimiter,
    rateLimitMessage,
    invalidRequestMessage,
    maxBytes = MAX_REQUEST_BODY_BYTES,
  } = options;

  const clientIp = extractClientIp(request);
  const limit = rateLimiter.check(clientIp);
  if (!limit.allowed) {
    return {
      ok: false,
      response: jsonErrorResponse(
        429,
        {
          error: rateLimitMessage,
          code: 'rate_limited',
          retryable: true,
          phase,
        },
        { 'Retry-After': String(limit.retryAfterSec) },
      ),
    };
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      return {
        ok: false,
        response: jsonErrorResponse(413, {
          error: 'Request payload is too large.',
          code: 'invalid_request',
          retryable: false,
          phase,
        }),
      };
    }
  }

  let body: unknown;
  try {
    const rawBody = await readBoundedRequestBody(request.body, maxBytes);
    if (rawBody === null) {
      return {
        ok: false,
        response: jsonErrorResponse(413, {
          error: 'Request payload is too large.',
          code: 'invalid_request',
          retryable: false,
          phase,
        }),
      };
    }
    body = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: jsonErrorResponse(400, {
        error: 'Request body must be valid JSON.',
        code: 'invalid_request',
        retryable: false,
        phase,
      }),
    };
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonErrorResponse(400, {
        error: invalidRequestMessage,
        code: 'invalid_request',
        retryable: false,
        phase,
      }),
    };
  }

  return { ok: true, data: parsed.data };
}
