import { NextResponse } from 'next/server';
import { QuestionsRequestSchema, type ApiError } from '@/lib/contracts';
import { runQuestionsPipeline } from '@/lib/server/pipeline';
import { extractClientIp, questionsRateLimiter } from '@/lib/server/rate-limit';
import { readBoundedRequestBody } from '@/lib/server/request-body';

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
  const limit = questionsRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return errorResponse(
      429,
      {
        error: 'Too many question-generation requests. Please wait a moment and try again.',
        code: 'rate_limited',
        retryable: true,
        phase: 'phase_b',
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
        phase: 'phase_b',
      });
    }
  }

  let body: unknown;
  try {
    const rawBody = await readBoundedRequestBody(
      request.body,
      MAX_REQUEST_BODY_BYTES,
    );
    if (rawBody === null) {
      return errorResponse(413, {
        error: 'Request payload is too large.',
        code: 'invalid_request',
        retryable: false,
        phase: 'phase_b',
      });
    }
    body = JSON.parse(rawBody);
  } catch {
    return errorResponse(400, {
      error: 'Request body must be valid JSON.',
      code: 'invalid_request',
      retryable: false,
      phase: 'phase_b',
    });
  }

  const parsed = QuestionsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, {
      error: 'Invalid questions request. Send only verified structured gaps without rawText or spans.',
      code: 'invalid_request',
      retryable: false,
      phase: 'phase_b',
    });
  }

  try {
    const result = await runQuestionsPipeline(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 200 });
  } catch {
    return errorResponse(500, {
      error: 'Unexpected error while generating follow-up questions. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_b',
    });
  }
}
