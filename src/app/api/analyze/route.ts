import { NextResponse } from 'next/server';
import {
  AnalyzeRequestSchema,
  type AnalyzePhaseEvent,
} from '@/lib/contracts';
import { PipelineError, runAnalyzePipeline } from '@/lib/server/pipeline';
import { analyzeRateLimiter } from '@/lib/server/rate-limit';
import {
  jsonErrorResponse,
  parseBoundedJsonRequest,
} from '@/lib/server/request-body';

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const parsed = await parseBoundedJsonRequest({
    request,
    schema: AnalyzeRequestSchema,
    phase: null,
    rateLimiter: analyzeRateLimiter,
    rateLimitMessage:
      'Too many analysis requests. Please wait a moment and try again.',
    invalidRequestMessage:
      'Invalid analyze request. Ensure the original brief is 1 to 15,000 characters and masked text expansion is within limits.',
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  const wantsStream =
    request.headers.get('accept')?.includes('application/x-ndjson') ?? false;

  if (!wantsStream) {
    try {
      const result = await runAnalyzePipeline(parsed.data, {
        signal: request.signal,
      });
      return NextResponse.json(result, { status: 200 });
    } catch (err) {
      if (err instanceof PipelineError) {
        return jsonErrorResponse(err.status, err.body);
      }
      return jsonErrorResponse(500, {
        error: 'Unexpected error while analyzing brief. Please retry.',
        code: 'provider_unavailable',
        retryable: true,
        phase: null,
      });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (event: AnalyzePhaseEvent) => {
        if (closed || request.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream may already be cancelled by client abort
        }
      };

      try {
        const result = await runAnalyzePipeline(parsed.data, {
          signal: request.signal,
          onPhase: emit,
        });
        emit({ type: 'result', data: result });
      } catch (err) {
        if (err instanceof PipelineError) {
          emit({ type: 'error', status: err.status, error: err.body });
        } else {
          emit({
            type: 'error',
            status: 500,
            error: {
              error: 'Unexpected error while analyzing brief. Please retry.',
              code: 'provider_unavailable',
              retryable: true,
              phase: null,
            },
          });
        }
      } finally {
        finish();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
