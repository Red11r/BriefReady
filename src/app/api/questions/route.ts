import { NextResponse } from 'next/server';
import { QuestionsRequestSchema, type ApiError } from '@/lib/contracts';
import { runQuestionsPipeline } from '@/lib/server/pipeline';
import { extractClientIp, questionsRateLimiter } from '@/lib/server/rate-limit';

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

  let body: unknown;
  try {
    body = await request.json();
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
    const result = await runQuestionsPipeline(parsed.data);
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
