import { describe, expect, it } from 'vitest';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  AnalyzeRequestSchema,
  BriefExportSchema,
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  QuestionsRequestSchema,
  QuestionsResponseSchema,
  SampleBriefSchema,
  UpdateExtractionSchema,
  UpdateRequestSchema,
  toStrictJsonSchema,
} from '@/lib/contracts';
import { SAMPLES } from '@/lib/samples';
import { maskPii } from '@/lib/pii';

const FORBIDDEN_TYPES = new Set(['date', 'map', 'set']);

function assertStrictJsonSchema(node: unknown, path = '$'): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => assertStrictJsonSchema(item, `${path}[${index}]`));
    return;
  }
  if (typeof node !== 'object' || node === null) {
    return;
  }

  const record = node as Record<string, unknown>;

  if (typeof record.type === 'string') {
    expect(FORBIDDEN_TYPES.has(record.type), `${path} uses forbidden type "${record.type}"`).toBe(
      false,
    );
  }
  if (Array.isArray(record.type)) {
    for (const t of record.type) {
      if (typeof t === 'string') {
        expect(FORBIDDEN_TYPES.has(t), `${path} uses forbidden type "${t}"`).toBe(false);
      }
    }
  }

  if (record.format === 'date' || record.format === 'date-time') {
    throw new Error(`${path} contains forbidden date/date-time format`);
  }

  const isObject =
    record.type === 'object' ||
    (typeof record.properties === 'object' && record.properties !== null);

  if (isObject) {
    expect(record.additionalProperties, `${path} must set additionalProperties: false`).toBe(false);
    if (typeof record.properties === 'object' && record.properties !== null) {
      const props = record.properties as Record<string, unknown>;
      const required = Array.isArray(record.required) ? record.required : [];
      for (const propKey of Object.keys(props)) {
        expect(
          required.includes(propKey),
          `${path}.required must include property "${propKey}"`,
        ).toBe(true);
        assertStrictJsonSchema(props[propKey], `${path}.properties.${propKey}`);
      }
    }
  }

  for (const key of ['items', 'prefixItems', 'anyOf', 'oneOf', 'allOf', 'not']) {
    if (key in record) {
      assertStrictJsonSchema(record[key], `${path}.${key}`);
    }
  }

  for (const key of ['$defs', 'definitions']) {
    const defs = record[key];
    if (typeof defs === 'object' && defs !== null) {
      for (const [defName, defSchema] of Object.entries(defs as Record<string, unknown>)) {
        assertStrictJsonSchema(defSchema, `${path}.${key}.${defName}`);
      }
    }
  }
}

describe('toStrictJsonSchema', () => {
  it('produces strict cross-provider JSON Schema for PhaseAExtractionSchema', () => {
    const schema = toStrictJsonSchema(PhaseAExtractionSchema);
    expect(schema.type).toBe('object');
    expect(schema).not.toHaveProperty('$schema');
    expect(toStrictJsonSchema(PhaseAExtractionSchema)).toBe(schema);
    assertStrictJsonSchema(schema);
  });

  it('produces strict cross-provider JSON Schema for PhaseBQuestionsSchema', () => {
    const schema = toStrictJsonSchema(PhaseBQuestionsSchema);
    expect(schema.type).toBe('object');
    expect(schema).not.toHaveProperty('$schema');
    expect(toStrictJsonSchema(PhaseBQuestionsSchema)).toBe(schema);
    assertStrictJsonSchema(schema);
  });

  it('produces strict cross-provider JSON Schema for UpdateExtractionSchema', () => {
    const schema = toStrictJsonSchema(UpdateExtractionSchema);
    expect(schema.type).toBe('object');
    expect(schema).not.toHaveProperty('$schema');
    assertStrictJsonSchema(schema);
  });

  it('drops whyItMatters and option.impact from PhaseBQuestionsSchema', () => {
    const parsed = PhaseBQuestionsSchema.parse({
      questions: [
        {
          id: 'q1',
          rank: 1,
          prompt: 'Which currency is 50,000 in?',
          kind: 'currency',
          tag: 'Currency',
          linkedGapIds: ['amb-budget'],
          options: [
            {
              id: 'o1',
              label: 'A',
              text: 'INR (₹50,000)',
              effects: [{ target: 'budget', action: 'set_currency', value: 'INR' }],
            },
          ],
        },
      ],
    });
    expect(parsed.questions[0]).not.toHaveProperty('whyItMatters');
    expect(parsed.questions[0].options[0]).not.toHaveProperty('impact');
    expect(parsed.questions[0].kind).toBe('currency');
    expect(parsed.questions[0].tag).toBe('Currency');
  });

  it('strictly forbids raw chat text, spans, quotes, and rawClaims on QuestionsRequestSchema', () => {
    const valid = {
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
    expect(QuestionsRequestSchema.safeParse(valid).success).toBe(true);
    expect(
      QuestionsRequestSchema.safeParse({ ...valid, rawText: 'secret chat' }).success,
    ).toBe(false);
    expect(
      QuestionsRequestSchema.safeParse({ ...valid, spans: [] }).success,
    ).toBe(false);
    expect(
      QuestionsRequestSchema.safeParse({
        ...valid,
        conflicts: [
          {
            id: 'cf-1',
            type: 'budget_vs_scope',
            title: 'Clash',
            summary: 'Too low',
            severity: 'blocker',
            rawClaims: [{ claim: 'raw quote', spanId: null }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('validates UpdateRequestSchema and QuestionsResponseSchema', () => {
    expect(
      UpdateRequestSchema.safeParse({
        sourceId: 'src-2',
        rawText: 'Make it INR, skip Instagram sync.',
        piiCount: 0,
      }).success,
    ).toBe(true);
    expect(
      QuestionsResponseSchema.safeParse({
        questions: [],
        phaseBStatus: 'ok',
        loopStatus: 'ready',
        readyNote: 'All blockers confirmed.',
      }).success,
    ).toBe(true);
  });

  it('forbids user_override in PhaseAExtractionSchema origins', () => {
    const result = PhaseAExtractionSchema.safeParse({
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f1',
          key: 'goal',
          label: 'Goal',
          value: 'Build a landing page',
          origin: 'user_override',
          spanIds: [],
          currencyConfirmed: null,
        },
      ],
      checklist: [],
      conflicts: [],
    });
    expect(result.success).toBe(false);
  });
});

describe('AnalyzeRequestSchema', () => {
  it('accepts valid requests with explicit or null projectType', () => {
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Need a marketing website with contact form',
        projectType: 'website',
        piiCount: 0,
      }).success,
    ).toBe(true);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Need an app for my gym',
        projectType: null,
        piiCount: 2,
      }).success,
    ).toBe(true);
  });

  it('rejects empty, whitespace-only, oversized text, and negative piiCount', () => {
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: '',
        projectType: null,
        piiCount: 0,
      }).success,
    ).toBe(false);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: '   \n\t  ',
        projectType: null,
        piiCount: 0,
      }).success,
    ).toBe(false);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'a'.repeat(MAX_BRIEF_CHARS + 1),
        projectType: null,
        piiCount: 0,
      }).success,
    ).toBe(false);

    // .max(MAX_BRIEF_CHARS) must run BEFORE .trim()
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: ` ${'a'.repeat(MAX_BRIEF_CHARS)}`,
        projectType: null,
        piiCount: 0,
      }).success,
    ).toBe(false);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Valid text',
        projectType: null,
        piiCount: -1,
      }).success,
    ).toBe(false);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Valid text',
        projectType: null,
        piiCount: 1.5,
      }).success,
    ).toBe(false);
  });

  it('accepts a capped original brief when reversible PII placeholders expand its wire text', () => {
    const originalText = 'a@b.co '.repeat(2_100);
    const masked = maskPii(originalText);
    expect(originalText.length).toBeLessThanOrEqual(MAX_BRIEF_CHARS);
    expect(masked.maskedText.length).toBeGreaterThan(MAX_BRIEF_CHARS);

    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: masked.maskedText,
        projectType: null,
        piiCount: masked.counts.total,
        originalTextLength: originalText.length,
      }).success,
    ).toBe(true);
  });

  it('rejects inconsistent piiCount, excessive expansion, and <=15k overflow-routing bypasses without placeholders', () => {
    // piiCount > Math.floor(sourceLength / 5)
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'Need a site',
        projectType: null,
        piiCount: 3,
      }).success,
    ).toBe(false);

    // rawText.length > sourceLength + piiCount * MAX_PII_PLACEHOLDER_EXPANSION
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'a'.repeat(100),
        projectType: null,
        piiCount: 1,
        originalTextLength: 50,
      }).success,
    ).toBe(false);

    // SRV-8: crafted 15k payload claiming originalTextLength=7999 with 0 placeholders
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: 'a'.repeat(MAX_BRIEF_CHARS),
        projectType: null,
        piiCount: 701,
        originalTextLength: 7_999,
      }).success,
    ).toBe(false);

    // Genuine masked payload expanding from 7999 -> <= 8002 passes with matching placeholder
    const original = `${'a'.repeat(7_992)} a@b.co`;
    const masked = maskPii(original);
    expect(masked.maskedText.length).toBeGreaterThan(original.length);
    expect(masked.maskedText.length).toBeLessThanOrEqual(MAX_BRIEF_CHARS);
    expect(
      AnalyzeRequestSchema.safeParse({
        rawText: masked.maskedText,
        projectType: null,
        piiCount: masked.counts.total,
        originalTextLength: original.length,
      }).success,
    ).toBe(true);
  });
});

describe('Sample prompts', () => {
  it('contains exactly 4 prompt-only samples validating against SampleBriefSchema', () => {
    expect(SAMPLES).toHaveLength(4);
    for (const sample of SAMPLES) {
      const sampleResult = SampleBriefSchema.safeParse(sample);
      expect(
        sampleResult.success,
        `Sample "${sample.id}" failed SampleBriefSchema: ${sampleResult.success ? '' : sampleResult.error.message}`,
      ).toBe(true);
      expect('response' in sample).toBe(false);
    }
  });
});

describe('BriefExportSchema', () => {
  it('accepts a valid minimal brief.json export', () => {
    const valid = BriefExportSchema.safeParse({
      schemaVersion: '1.0',
      exportedAt: '2026-12-29T07:30:00.000Z',
      source: 'live',
      projectType: 'mobile_app',
      readinessScore: 15,
      isProjectRequest: true,
      spans: [],
      fields: [],
      checklist: [],
      missingItems: [
        {
          id: 'm1',
          field: 'budget',
          label: 'Budget',
          reason: 'Not mentioned in the brief.',
          severity: 'blocker',
        },
      ],
      ambiguousItems: [],
      questions: [],
      conflicts: [],
      confirmedFieldIds: [],
      unresolvedItemIds: ['m1'],
      openQuestionIds: [],
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 1,
        clashRuleCount: 0,
      },
    });
    expect(valid.success).toBe(true);
  });

  it('rejects out-of-range readinessScore and wrong schemaVersion', () => {
    const base = {
      schemaVersion: '1.0' as const,
      exportedAt: '2026-12-29T07:30:00.000Z',
      source: 'live' as const,
      projectType: null,
      readinessScore: 101,
      isProjectRequest: true,
      spans: [],
      fields: [],
      checklist: [],
      missingItems: [],
      ambiguousItems: [],
      questions: [],
      conflicts: [],
      confirmedFieldIds: [],
      unresolvedItemIds: [],
      openQuestionIds: [],
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 0,
        clashRuleCount: 0,
      },
    };

    expect(BriefExportSchema.safeParse(base).success).toBe(false);
    expect(
      BriefExportSchema.safeParse({ ...base, schemaVersion: '2.0', readinessScore: 50 }).success,
    ).toBe(false);
  });
});
