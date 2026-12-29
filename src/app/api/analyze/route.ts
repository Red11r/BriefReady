import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, type ApiError } from '@/lib/contracts';
import { PipelineError, runAnalyzePipeline } from '@/lib/server/pipeline';
import { analyzeRateLimiter, extractClientIp } from '@/lib/server/rate-limit';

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

  let body: unknown;
  try {
    body = await request.json();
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
    const result = await runAnalyzePipeline(parsed.data);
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
