import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorSchema } from '@/lib/contracts';

const { runUpdatePipelineMock, runQuestionsPipelineMock } = vi.hoisted(() => ({
  runUpdatePipelineMock: vi.fn(),
  runQuestionsPipelineMock: vi.fn(),
}));

vi.mock('@/lib/server/update', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/update')>(
    '@/lib/server/update',
  );
  return { ...actual, runUpdatePipeline: runUpdatePipelineMock };
});

vi.mock('@/lib/server/pipeline', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/pipeline')>(
    '@/lib/server/pipeline',
  );
  return { ...actual, runQuestionsPipeline: runQuestionsPipelineMock };
});

import { POST as questionsPost } from '@/app/api/questions/route';
import { POST as updatePost } from '@/app/api/update/route';

const VALID_QUESTIONS_BODY = {
  projectType: 'website',
  fields: [
    {
      key: 'budget',
      label: 'Budget',
      value: '50,000 (currency TBC)',
      origin: 'quote',
      currencyConfirmed: false,
    },
  ],
  checklist: [],
  missingItems: [],
  ambiguousItems: [],
  conflicts: [],
  dismissedGapIds: [],
  askedGapIds: [],
};

describe('POST /api/questions strict forbidden-field rejection', () => {
  beforeEach(() => {
    runQuestionsPipelineMock.mockReset();
  });

  it('accepts valid PII-masked structured brief state', async () => {
    runQuestionsPipelineMock.mockResolvedValueOnce({
      questions: [],
      phaseBStatus: 'skipped',
      loopStatus: 'ready',
      readyNote: null,
    });

    const res = await questionsPost(
      new Request('http://localhost/api/questions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.1',
        },
        body: JSON.stringify(VALID_QUESTIONS_BODY),
      }),
    );

    expect(res.status).toBe(200);
    expect(runQuestionsPipelineMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['rawText', { ...VALID_QUESTIONS_BODY, rawText: 'Secret raw chat' }],
    ['spans', { ...VALID_QUESTIONS_BODY, spans: [{ id: 's1', quote: 'secret' }] }],
    [
      'conflict rawClaims',
      {
        ...VALID_QUESTIONS_BODY,
        conflicts: [
          {
            id: 'cf-1',
            type: 'budget_vs_scope',
            title: 'Clash',
            summary: 'Mismatch',
            severity: 'blocker',
            rawClaims: [{ claim: 'raw quote', spanId: null }],
          },
        ],
      },
    ],
  ])('rejects forbidden field %s with 400', async (_label, body) => {
    const res = await questionsPost(
      new Request('http://localhost/api/questions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.2',
        },
        body: JSON.stringify(body),
      }),
    );

    expect(res.status).toBe(400);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runQuestionsPipelineMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/update validation & rate limiting', () => {
  beforeEach(() => {
    runUpdatePipelineMock.mockReset();
  });

  it('rejects empty rawText with 400', async () => {
    const res = await updatePost(
      new Request('http://localhost/api/update', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.10',
        },
        body: JSON.stringify({
          sourceId: 'src-2',
          rawText: '   ',
          piiCount: 0,
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.safeParse(await res.json()).success).toBe(true);
    expect(runUpdatePipelineMock).not.toHaveBeenCalled();
  });

  it('returns 200 for valid update request', async () => {
    runUpdatePipelineMock.mockResolvedValueOnce({
      sourceId: 'src-2',
      spans: [],
      fields: [],
      checklist: [],
      exclusions: [],
      ambiguousItems: [],
      conflicts: [],
      answerVerdicts: [],
      prismFlags: {
        available: false,
        missedInfo: false,
        missedInfoScore: null,
        currencyExplicit: null,
        retriedForMissedInfo: false,
        tentativeSpanIds: [],
        correctionSpanIds: [],
      },
      sourceWarning: null,
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 1,
        clashRuleCount: 0,
      },
      source: 'live',
    });

    const res = await updatePost(
      new Request('http://localhost/api/update', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.11',
        },
        body: JSON.stringify({
          sourceId: 'src-2',
          rawText: 'Use Razorpay.',
          piiCount: 0,
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(runUpdatePipelineMock).toHaveBeenCalledTimes(1);
  });
});
