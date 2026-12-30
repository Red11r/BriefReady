import { NextResponse } from 'next/server';
import { QuestionsRequestSchema } from '@/lib/contracts';
import { runQuestionsPipeline } from '@/lib/server/pipeline';
import { questionsRateLimiter } from '@/lib/server/rate-limit';
import {
  jsonErrorResponse,
  parseBoundedJsonRequest,
} from '@/lib/server/request-body';

export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseBoundedJsonRequest({
    request,
    schema: QuestionsRequestSchema,
    phase: 'phase_b',
    rateLimiter: questionsRateLimiter,
    rateLimitMessage:
      'Too many question-generation requests. Please wait a moment and try again.',
    invalidRequestMessage:
      'Invalid questions request. Send only verified structured gaps without rawText or spans.',
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const result = await runQuestionsPipeline(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 200 });
  } catch {
    return jsonErrorResponse(500, {
      error: 'Unexpected error while generating follow-up questions. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_b',
    });
  }
}
