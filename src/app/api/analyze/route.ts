import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, type ApiError } from '@/lib/contracts';
import { PipelineError, runAnalyzePipeline } from '@/lib/server/pipeline';
import { analyzeRateLimiter, extractClientIp } from '@/lib/server/rate-limit';

const MAX_REQUEST_BODY_BYTES = 128 * 1024;
export const maxDuration = 60;

function errorResponse(
  status: number,
  body: ApiError,
  headers?: HeadersInit,
): NextResponse<ApiError> {
  return NextResponse.json(body, { status, headers });
}

export async function POST(request: Request): Promise<NextResponse> {
  const clientIp = extractClientIp(request);
  const limit = analyzeRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return errorResponse(
      429,
      {
        error: 'Too many analysis requests. Please wait a moment and try again.',
        code: 'rate_limited',
        retryable: true,
        phase: null,
      },
      { 'Retry-After': String(limit.retryAfterSec) },
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_REQUEST_BODY_BYTES) {
      return errorResponse(413, {
        error: 'Request payload is too large.',
        code: 'invalid_request',
        retryable: false,
        phase: null,
      });
    }
  }

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_REQUEST_BODY_BYTES) {
      return errorResponse(413, {
        error: 'Request payload is too large.',
        code: 'invalid_request',
        retryable: false,
        phase: null,
      });
    }
    body = JSON.parse(rawBody);
  } catch {
    return errorResponse(400, {
      error: 'Request body must be valid JSON.',
      code: 'invalid_request',
      retryable: false,
      phase: null,
    });
  }

  const parsed = AnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, {
      error: 'Invalid analyze request. Ensure brief text is 1 to 15,000 characters and piiCount is a non-negative integer.',
      code: 'invalid_request',
      retryable: false,
      phase: null,
    });
  }

  try {
    const result = await runAnalyzePipeline(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof PipelineError) {
      return errorResponse(err.status, err.body);
    }
    return errorResponse(500, {
      error: 'Unexpected error while analyzing brief. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: null,
    });
  }
}
