import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  ApiErrorSchema,
  type AnalyzePhaseEvent,
  type AnalyzeResponse,
} from '@/lib/contracts';

const { runAnalyzePipelineMock } = vi.hoisted(() => ({
  runAnalyzePipelineMock: vi.fn(),
}));

vi.mock('@/lib/server/pipeline', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/pipeline')>(
    '@/lib/server/pipeline',
  );
  return {
    ...actual,
    runAnalyzePipeline: runAnalyzePipelineMock,
  };
});

import { POST as analyzePost } from '@/app/api/analyze/route';
import { PipelineError } from '@/lib/server/pipeline';

const SAMPLE_RESPONSE: AnalyzeResponse = {
  analysis: {
    isProjectRequest: true,
    detectedProjectType: 'website',
    spans: [],
    ambiguousItems: [],
    missingItems: [],
    fields: [],
    checklist: [],
    questions: [],
    conflicts: [],
  },
  verificationMeta: {
    totalSpans: 0,
    exactCount: 0,
    normalizedCount: 0,
    unverifiedCount: 0,
    downgradedItemIds: [],
    durationMs: 1,
    clashRuleCount: 4,
  },
  source: 'live',
  phaseBStatus: 'skipped',
};

function makeNdjsonRequest(
  ip: string,
  signal?: AbortSignal,
): Request {
  return new Request('http://localhost/api/analyze', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'application/x-ndjson',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({
      rawText: 'Need a website with Razorpay checkout.',
      projectType: 'website',
      piiCount: 0,
    }),
  });
}

async function readNdjsonEvents(response: Response): Promise<AnalyzePhaseEvent[]> {
  const text = await response.text();
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as AnalyzePhaseEvent);
}

describe('POST /api/analyze NDJSON streaming', () => {
  beforeEach(() => {
    runAnalyzePipelineMock.mockReset();
  });

  it('streams phase events in order followed by result with expected headers', async () => {
    runAnalyzePipelineMock.mockImplementationOnce(
      async (
        _req: unknown,
        options?: { onPhase?: (event: AnalyzePhaseEvent) => void },
      ) => {
        options?.onPhase?.({ type: 'phase', phase: 'extracting' });
        options?.onPhase?.({ type: 'phase', phase: 'verifying' });
        options?.onPhase?.({
          type: 'phase',
          phase: 'questions',
          summary: {
            verifiedQuotes: 2,
            unverifiedQuotes: 0,
            clashCount: 0,
            isProjectRequest: true,
            hasGaps: true,
          },
        });
        return SAMPLE_RESPONSE;
      },
    );

    const res = await analyzePost(makeNdjsonRequest('198.51.100.10'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/x-ndjson; charset=utf-8',
    );
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(res.headers.get('x-accel-buffering')).toBe('no');

    const events = await readNdjsonEvents(res);
    expect(events).toEqual([
      { type: 'phase', phase: 'extracting' },
      { type: 'phase', phase: 'verifying' },
      {
        type: 'phase',
        phase: 'questions',
        summary: {
          verifiedQuotes: 2,
          unverifiedQuotes: 0,
          clashCount: 0,
          isProjectRequest: true,
          hasGaps: true,
        },
      },
      { type: 'result', data: SAMPLE_RESPONSE },
    ]);
  });

  it('emits structured error event on PipelineError and 500 error event on unexpected throw', async () => {
    runAnalyzePipelineMock.mockImplementationOnce(
      async (
        _req: unknown,
        options?: { onPhase?: (event: AnalyzePhaseEvent) => void },
      ) => {
        options?.onPhase?.({ type: 'phase', phase: 'extracting' });
        throw new PipelineError(504, {
          error: 'Timed out.',
          code: 'timeout',
          retryable: true,
          phase: 'phase_a',
        });
      },
    );

    const pipeErrRes = await analyzePost(makeNdjsonRequest('198.51.100.11'));
    expect(pipeErrRes.status).toBe(200);
    expect(await readNdjsonEvents(pipeErrRes)).toEqual([
      { type: 'phase', phase: 'extracting' },
      {
        type: 'error',
        status: 504,
        error: {
          error: 'Timed out.',
          code: 'timeout',
          retryable: true,
          phase: 'phase_a',
        },
      },
    ]);

    runAnalyzePipelineMock.mockRejectedValueOnce(new Error('boom'));
    const unknownErrRes = await analyzePost(makeNdjsonRequest('198.51.100.12'));
    expect(unknownErrRes.status).toBe(200);
    expect(await readNdjsonEvents(unknownErrRes)).toEqual([
      {
        type: 'error',
        status: 500,
        error: {
          error: 'Unexpected error while analyzing brief. Please retry.',
          code: 'provider_unavailable',
          retryable: true,
          phase: null,
        },
      },
    ]);
  });

  it('stops emitting events and closes cleanly when the request signal aborts mid-stream', async () => {
    const controller = new AbortController();

    runAnalyzePipelineMock.mockImplementationOnce(
      async (
        _req: unknown,
        options?: {
          signal?: AbortSignal;
          onPhase?: (event: AnalyzePhaseEvent) => void;
        },
      ) => {
        options?.onPhase?.({ type: 'phase', phase: 'extracting' });
        controller.abort();
        // Should be dropped cleanly because request.signal.aborted is true
        options?.onPhase?.({ type: 'phase', phase: 'verifying' });
        return SAMPLE_RESPONSE;
      },
    );

    const res = await analyzePost(
      makeNdjsonRequest('198.51.100.13', controller.signal),
    );
    expect(res.status).toBe(200);
    const events = await readNdjsonEvents(res);
    expect(events).toEqual([{ type: 'phase', phase: 'extracting' }]);
  });
});

describe('POST /api/analyze request validation', () => {
  beforeEach(() => {
    runAnalyzePipelineMock.mockReset();
  });

  it('rejects malformed JSON with 400', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '192.0.2.1',
      },
      body: '{not valid json',
    });
    const res = await analyzePost(req);
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runAnalyzePipelineMock).not.toHaveBeenCalled();
  });

  it('rejects briefs over 15,000 chars with 400', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '192.0.2.2',
      },
      body: JSON.stringify({
        rawText: 'a'.repeat(MAX_BRIEF_CHARS + 1),
        projectType: null,
        piiCount: 0,
      }),
    });
    const res = await analyzePost(req);
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runAnalyzePipelineMock).not.toHaveBeenCalled();
  });

  it('rejects negative piiCount with 400', async () => {
    const req = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '192.0.2.3',
      },
      body: JSON.stringify({
        rawText: 'Need a sneaker store website with Razorpay checkout.',
        projectType: null,
        piiCount: -1,
      }),
    });
    const res = await analyzePost(req);
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runAnalyzePipelineMock).not.toHaveBeenCalled();
  });

  it('rejects payloads over 128 KB with 413', async () => {
    const oversizedBody = JSON.stringify({
      rawText: 'a'.repeat(135_000),
      projectType: null,
      piiCount: 0,
    });
    const res = await analyzePost(
      new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '192.0.2.50',
        },
        body: oversizedBody,
      }),
    );
    expect(res.status).toBe(413);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runAnalyzePipelineMock).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After once IP limit is exceeded', async () => {
    let analyze429: Response | null = null;
    for (let i = 0; i < 13; i++) {
      const res = await analyzePost(
        new Request('http://localhost/api/analyze', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '198.51.100.201',
          },
          body: '{invalid',
        }),
      );
      if (res.status === 429) {
        analyze429 = res;
        break;
      }
    }
    expect(analyze429).not.toBeNull();
    expect(Number(analyze429!.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(runAnalyzePipelineMock).not.toHaveBeenCalled();
  });
});
