import { UpdateRequestSchema } from '@/lib/update-contracts';
import { runUpdatePipeline } from '@/lib/server/update';
import { PipelineError } from '@/lib/server/pipeline';
import { analyzeRateLimiter } from '@/lib/server/rate-limit';
import { jsonErrorResponse, parseBoundedJsonRequest } from '@/lib/server/request-body';

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseBoundedJsonRequest({
    request,
    schema: UpdateRequestSchema,
    rateLimiter: analyzeRateLimiter,
    phase: 'phase_a',
    rateLimitMessage: 'Too many updates. Try again shortly.',
    invalidRequestMessage: 'Check your update and its 15,000 character limit.',
  });
  if (!parsed.ok) return parsed.response;
  try {
    return Response.json(await runUpdatePipeline(parsed.data, request.signal));
  } catch (error) {
    if (error instanceof PipelineError) return jsonErrorResponse(error.status, error.body);
    return jsonErrorResponse(500, {
      error: 'Could not process this update. Please retry.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_a',
    });
  }
}
