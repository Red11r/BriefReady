import { NextResponse } from 'next/server';
import { UpdateRequestSchema } from '@/lib/contracts';
import { PipelineError } from '@/lib/server/pipeline';
import { updateRateLimiter } from '@/lib/server/rate-limit';
import {
  jsonErrorResponse,
  parseBoundedJsonRequest,
} from '@/lib/server/request-body';
import { runUpdatePipeline } from '@/lib/server/update';

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseBoundedJsonRequest({
    request,
    schema: UpdateRequestSchema,
    phase: 'update',
    rateLimiter: updateRateLimiter,
    rateLimitMessage:
      'Too many update requests. Please wait a moment and try again.',
    invalidRequestMessage:
      'Invalid update request. Ensure the follow-up message is 1 to 15,000 characters and masked text expansion is within limits.',
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const result = await runUpdatePipeline(parsed.data, {
      signal: request.signal,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof PipelineError) {
      return jsonErrorResponse(err.status, err.body);
    }
    return jsonErrorResponse(500, {
      error: 'Unexpected error while updating brief. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'update',
    });
  }
}
