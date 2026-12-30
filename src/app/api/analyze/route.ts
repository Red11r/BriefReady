import { NextResponse } from 'next/server';
import {
  AnalyzeRequestSchema,
  type AnalyzePhaseEvent,
  type ApiError,
} from '@/lib/contracts';
import { PipelineError, runAnalyzePipeline } from '@/lib/server/pipeline';
import { analyzeRateLimiter, extractClientIp } from '@/lib/server/rate-limit';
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

export async function POST(request: Request): Promise<Response> {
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
    const rawBody = await readBoundedRequestBody(
      request.body,
      MAX_REQUEST_BODY_BYTES,
    );
    if (rawBody === null) {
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
      error: 'Invalid analyze request. Ensure the original brief is 1 to 15,000 characters and masked text expansion is within limits.',
      code: 'invalid_request',
      retryable: false,
      phase: null,
    });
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
