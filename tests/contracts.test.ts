import { describe, expect, it } from 'vitest';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  AnalyzeRequestSchema,
  BriefAnalysisSchema,
  BriefExportSchema,
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  QuestionsRequestSchema,
  SampleBriefSchema,
  toStrictJsonSchema,
} from '@/lib/contracts';
import { SAMPLES } from '@/lib/samples';
import { SAMPLE_FIXTURES } from './fixtures/samples';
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

describe('Sample fixtures', () => {
  it('contains exactly 4 frozen samples validating against SampleBriefSchema & BriefAnalysisSchema', () => {
    expect(SAMPLES).toHaveLength(4);

    for (const sample of SAMPLE_FIXTURES) {
      const sampleResult = SampleBriefSchema.safeParse(sample);
      expect(
        sampleResult.success,
        `Sample "${sample.id}" failed SampleBriefSchema: ${
          sampleResult.success ? '' : sampleResult.error.message
        }`,
      ).toBe(true);

      const analysisResult = BriefAnalysisSchema.safeParse(sample.response.analysis);
      expect(
        analysisResult.success,
        `Sample "${sample.id}" failed BriefAnalysisSchema: ${
          analysisResult.success ? '' : analysisResult.error.message
        }`,
      ).toBe(true);

      expect(sample.response.source).toBe('sample-cache');
    }
  });

  it('has unique IDs, zero dangling references, exact offsets, and anti-hallucination invariants', () => {
    for (const sample of SAMPLE_FIXTURES) {
      const { analysis, verificationMeta } = sample.response;

      const spanIds = new Set<string>();
      const entityIds = new Set<string>();
      const gapIds = new Set<string>();

      const addUnique = (id: string, bucket: Set<string>, label: string) => {
        expect(bucket.has(id), `${sample.id}: duplicate ${label} id "${id}"`).toBe(false);
        bucket.add(id);
      };

      for (const span of analysis.spans) {
        addUnique(span.id, spanIds, 'span');
        if (span.verificationStatus === 'exact') {
          expect(span.start, `${sample.id}: exact span "${span.id}" missing start`).not.toBeNull();
          expect(span.end, `${sample.id}: exact span "${span.id}" missing end`).not.toBeNull();
          expect(sample.rawText.slice(span.start!, span.end!)).toBe(span.quote);
        }
        if (span.verificationStatus === 'normalized') {
          expect(span.start, `${sample.id}: normalized span "${span.id}" missing start`).not.toBeNull();
          expect(span.end, `${sample.id}: normalized span "${span.id}" missing end`).not.toBeNull();
          expect(Number.isInteger(span.start)).toBe(true);
          expect(Number.isInteger(span.end)).toBe(true);
          expect(span.start!).toBeGreaterThanOrEqual(0);
          expect(span.end!).toBeGreaterThan(span.start!);
          expect(span.end!).toBeLessThanOrEqual(sample.rawText.length);
        }
        if (span.verificationStatus === 'unverified') {
          expect(span.start, `${sample.id}: unverified span "${span.id}" must have null start`).toBeNull();
          expect(span.end, `${sample.id}: unverified span "${span.id}" must have null end`).toBeNull();
        }
      }

      for (const item of analysis.ambiguousItems) {
        addUnique(item.id, entityIds, 'entity');
        gapIds.add(item.id);
        if (item.spanId !== null) {
          expect(spanIds.has(item.spanId), `${sample.id}: ambiguous "${item.id}" dangling spanId "${item.spanId}"`).toBe(true);
        }
      }

      for (const item of analysis.missingItems) {
        addUnique(item.id, entityIds, 'entity');
        gapIds.add(item.id);
      }

      for (const field of analysis.fields) {
        addUnique(field.id, entityIds, 'entity');
        if (field.origin === 'needs_review') {
          gapIds.add(field.id);
        }
        for (const sid of field.spanIds) {
          expect(spanIds.has(sid), `${sample.id}: field "${field.id}" dangling spanId "${sid}"`).toBe(true);
        }
      }

      for (const check of analysis.checklist) {
        addUnique(check.id, entityIds, 'entity');
        if (check.status === 'needs_review' || check.status === 'tbc') {
          gapIds.add(check.id);
        }
        for (const sid of check.spanIds) {
          expect(spanIds.has(sid), `${sample.id}: checklist "${check.id}" dangling spanId "${sid}"`).toBe(true);
        }
      }

      for (const conflict of analysis.conflicts) {
        addUnique(conflict.id, entityIds, 'entity');
        gapIds.add(conflict.id);
        for (const claim of conflict.rawClaims) {
          if (claim.spanId !== null) {
            expect(
              spanIds.has(claim.spanId),
              `${sample.id}: conflict "${conflict.id}" dangling spanId "${claim.spanId}"`,
            ).toBe(true);
          }
        }
      }

      for (const q of analysis.questions) {
        addUnique(q.id, entityIds, 'entity');
        const optionIds = new Set<string>();
        for (const opt of q.options) {
          addUnique(opt.id, optionIds, `question "${q.id}" option`);
        }
        if (q.selectedOptionId !== null) {
          expect(
            optionIds.has(q.selectedOptionId),
            `${sample.id}: question "${q.id}" dangling selectedOptionId "${q.selectedOptionId}"`,
          ).toBe(true);
        }
        for (const gid of q.linkedGapIds) {
          expect(
            gapIds.has(gid) || entityIds.has(gid),
            `${sample.id}: question "${q.id}" dangling linkedGapId "${gid}"`,
          ).toBe(true);
        }
      }

      // Check span.linkedItemIds resolve to real items
      for (const span of analysis.spans) {
        for (const itemId of span.linkedItemIds) {
          expect(
            entityIds.has(itemId),
            `${sample.id}: span "${span.id}" dangling linkedItemId "${itemId}"`,
          ).toBe(true);
        }
      }

      // Invariant: unverified spans never back quote-origin or confirmed checklist items
      const unverifiedSpanIds = new Set(
        analysis.spans
          .filter((s) => s.verificationStatus === 'unverified')
          .map((s) => s.id),
      );

      for (const field of analysis.fields) {
        if (field.origin === 'quote') {
          for (const sid of field.spanIds) {
            expect(
              unverifiedSpanIds.has(sid),
              `${sample.id}: quote-origin field "${field.id}" references unverified span "${sid}"`,
            ).toBe(false);
          }
        }
      }

      for (const check of analysis.checklist) {
        if (check.origin === 'quote' || check.status === 'confirmed') {
          for (const sid of check.spanIds) {
            expect(
              unverifiedSpanIds.has(sid),
              `${sample.id}: confirmed/quote checklist "${check.id}" references unverified span "${sid}"`,
            ).toBe(false);
          }
        }
        if (check.origin === 'needs_review') {
          expect(
            check.status,
            `${sample.id}: needs_review checklist "${check.id}" must not be confirmed`,
          ).not.toBe('confirmed');
        }
      }

      // VerificationMeta counts match spans
      expect(verificationMeta.totalSpans).toBe(analysis.spans.length);
      expect(verificationMeta.exactCount).toBe(
        analysis.spans.filter((s) => s.verificationStatus === 'exact').length,
      );
      expect(verificationMeta.normalizedCount).toBe(
        analysis.spans.filter((s) => s.verificationStatus === 'normalized').length,
      );
      expect(verificationMeta.unverifiedCount).toBe(
        analysis.spans.filter((s) => s.verificationStatus === 'unverified').length,
      );
    }
  });
});

describe('BriefExportSchema', () => {
  it('accepts a valid minimal brief.json export', () => {
    const valid = BriefExportSchema.safeParse({
      schemaVersion: '1.0',
      exportedAt: '2026-12-29T07:30:00.000Z',
      source: 'sample-cache',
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

describe('QuestionsRequestSchema bounds', () => {
  it('enforces array and string length bounds', () => {
    const empty = {
      projectType: 'website' as const,
      fields: [],
      checklist: [],
      missingItems: [],
      ambiguousItems: [],
      conflicts: [],
    };
    expect(QuestionsRequestSchema.safeParse(empty).success).toBe(true);

    const tooManyFields = Array.from({ length: 101 }, (_, i) => ({
      id: `f-${i}`,
      key: 'goal' as const,
      label: 'Goal',
      value: null,
      origin: 'quote' as const,
      spanIds: [],
    }));
    expect(
      QuestionsRequestSchema.safeParse({ ...empty, fields: tooManyFields }).success,
    ).toBe(false);

    expect(
      QuestionsRequestSchema.safeParse({
        ...empty,
        fields: [
          {
            id: 'f-raw',
            key: 'goal' as const,
            label: 'Goal',
            value: 'should be forbidden',
            origin: 'quote' as const,
            spanIds: [],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      QuestionsRequestSchema.safeParse({
        ...empty,
        conflicts: [
          {
            id: 'c-raw',
            type: 'budget_vs_scope' as const,
            title: 'Clash',
            summary: 'Summary',
            rawClaims: [{ claim: 'secret quote', spanId: null }],
            severity: 'blocker' as const,
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      QuestionsRequestSchema.safeParse({
        ...empty,
        missingItems: [
          {
            id: 'm1',
            field: 'budget',
            label: 'x'.repeat(2_001),
            reason: 'Too long label',
            severity: 'blocker' as const,
          },
        ],
      }).success,
    ).toBe(false);
  });
});
