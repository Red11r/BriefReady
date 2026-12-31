import { NextResponse } from 'next/server';
import { QuestionsRequestSchema } from '@/lib/contracts';
import { PipelineError, runQuestionsPipeline } from '@/lib/server/pipeline';
import { questionsRateLimiter } from '@/lib/server/rate-limit';
import {
  jsonErrorResponse,
  parseBoundedJsonRequest,
} from '@/lib/server/request-body';

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseBoundedJsonRequest({
    request,
    schema: QuestionsRequestSchema,
    phase: 'phase_b',
    rateLimiter: questionsRateLimiter,
    rateLimitMessage:
      'Too many question refresh requests. Please wait a moment and try again.',
    invalidRequestMessage:
      'Invalid questions request. Raw chat text, spans, verbatim quotes, and rawClaims are not allowed on this endpoint.',
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const result = await runQuestionsPipeline(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof PipelineError) {
      return jsonErrorResponse(err.status, err.body);
    }
    console.warn('[BriefReady /api/questions] unexpected error', {
      name: err instanceof Error ? err.name : typeof err,
    });
    return jsonErrorResponse(500, {
      error: 'Unexpected error while generating follow-up questions. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_b',
    });
  }
}
