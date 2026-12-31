/**
 * SSR-safe `sessionStorage` persistence helpers.
 *
 * Session-only, zero permanent server storage, zero brief text in URLs.
 * Automatically migrates legacy single-`rawText` sessions to append-only
 * `sources: [{ id: 'src-1', ... }]`. Strips `undo` snapshot if quota is tight.
 * Call from client `useEffect` / event handlers only.
 */
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  BriefAnalysisSchema,
  CopiedQuestionsSnapshotSchema,
  PhaseBStatusSchema,
  ProjectTypeSchema,
  ResponseSourceSchema,
  SourceEntrySchema,
  TurnRecordSchema,
  VerificationMetaSchema,
  WorkspaceLoopStatusSchema,
  isRecord,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import { isBriefEstimateReady } from '@/lib/readiness';
import type { WorkspaceState } from './workspace-reducer';

export const SESSION_STORAGE_KEY = 'briefready.session.v1';

const VALID_PII_KINDS = new Set<PiiEntry['kind']>([
  'email',
  'phone',
  'url',
  'name',
]);

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isValidPiiEntry(value: unknown): value is PiiEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.kind === 'string' &&
    VALID_PII_KINDS.has(value.kind as PiiEntry['kind']) &&
    typeof value.placeholder === 'string' &&
    typeof value.original === 'string' &&
    isNonNegInt(value.origStart) &&
    isNonNegInt(value.origEnd) &&
    isNonNegInt(value.maskedStart) &&
    isNonNegInt(value.maskedEnd) &&
    value.origEnd >= value.origStart &&
    value.maskedEnd >= value.maskedStart
  );
}

function parseAnalysisField(
  raw: unknown,
): { ok: true; value: WorkspaceState['analysis'] } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const candidate =
    isRecord(raw) && Array.isArray(raw.questions)
      ? {
          ...raw,
          questions: raw.questions.filter(
            (q) => !(isRecord(q) && q.review === true),
          ),
        }
      : raw;
  const parsed = BriefAnalysisSchema.safeParse(candidate);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

function parseStagedSelections(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.length > 0) {
      out[key] = value;
    }
  }
  return out;
}

export function parseWorkspaceState(raw: unknown): WorkspaceState | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.rawText !== 'string' || raw.rawText.length > MAX_BRIEF_CHARS) {
    return null;
  }
  if (!Array.isArray(raw.piiEntries) || !raw.piiEntries.every(isValidPiiEntry)) {
    return null;
  }
  if (
    typeof raw.piiEnabled !== 'boolean' ||
    typeof raw.maskUrls !== 'boolean' ||
    typeof raw.maskNames !== 'boolean'
  ) {
    return null;
  }

  let projectTypeOverride: WorkspaceState['projectTypeOverride'] = null;
  if (raw.projectTypeOverride !== null && raw.projectTypeOverride !== undefined) {
    const parsedType = ProjectTypeSchema.safeParse(raw.projectTypeOverride);
    if (!parsedType.success) return null;
    projectTypeOverride = parsedType.data;
  }

  const parsedAnalysis = parseAnalysisField(raw.analysis);
  if (!parsedAnalysis.ok) return null;
  const analysis = parsedAnalysis.value;

  let verificationMeta: WorkspaceState['verificationMeta'] = null;
  if (raw.verificationMeta !== null && raw.verificationMeta !== undefined) {
    const parsedMeta = VerificationMetaSchema.safeParse(raw.verificationMeta);
    if (!parsedMeta.success) return null;
    verificationMeta = parsedMeta.data;
  }

  let source: WorkspaceState['source'] = null;
  if (raw.source !== null && raw.source !== undefined) {
    const parsedSource = ResponseSourceSchema.safeParse(raw.source);
    if (!parsedSource.success) return null;
    source = parsedSource.data;
  }

  let phaseBStatus: WorkspaceState['phaseBStatus'] = null;
  if (raw.phaseBStatus !== null && raw.phaseBStatus !== undefined) {
    const parsedStatus = PhaseBStatusSchema.safeParse(raw.phaseBStatus);
    if (!parsedStatus.success) return null;
    phaseBStatus = parsedStatus.data;
  }

  const activeSampleId =
    typeof raw.activeSampleId === 'string' ? raw.activeSampleId : null;

  // Migrate legacy rawText-only sessions to append-only sources[0] = src-1.
  let sources: WorkspaceState['sources'] = [];
  if (Array.isArray(raw.sources)) {
    const parsedSources = raw.sources.map((s) => SourceEntrySchema.safeParse(s));
    if (parsedSources.some((r) => !r.success)) return null;
    sources = parsedSources.map((r) => r.data!);
  } else if (raw.rawText.length > 0 || analysis !== null) {
    sources = [
      {
        id: 'src-1',
        label: 'Source 1: Original brief',
        text: raw.rawText,
        submittedAt: '1970-01-01T00:00:00.000Z',
        piiEntries: raw.piiEntries,
      },
    ];
  }

  const turns = Array.isArray(raw.turns)
    ? raw.turns
        .map((t) => TurnRecordSchema.safeParse(t))
        .filter((r) => r.success)
        .map((r) => r.data)
    : [];

  const dismissedGapIds = parseStringArray(raw.dismissedGapIds);
  const askedGapIds = parseStringArray(raw.askedGapIds);

  const parsedLoop = WorkspaceLoopStatusSchema.safeParse(raw.loopStatus);
  const loopStatus: WorkspaceState['loopStatus'] = parsedLoop.success
    ? parsedLoop.data
    : analysis
      ? isBriefEstimateReady(analysis, { dismissedGapIds })
        ? 'ready'
        : 'open'
      : 'idle';

  const readyNote = typeof raw.readyNote === 'string' ? raw.readyNote : null;
  const questionsError =
    typeof raw.questionsError === 'string' ? raw.questionsError : null;
  const composerText =
    typeof raw.composerText === 'string' ? raw.composerText : '';
  const stagedSelections = parseStagedSelections(raw.stagedSelections);

  const parsedSnapshot =
    raw.copiedQuestionsSnapshot !== null &&
    raw.copiedQuestionsSnapshot !== undefined
      ? CopiedQuestionsSnapshotSchema.safeParse(raw.copiedQuestionsSnapshot)
      : null;
  const copiedQuestionsSnapshot = parsedSnapshot?.success
    ? parsedSnapshot.data
    : null;

  const revision = isNonNegInt(raw.revision) ? raw.revision : 0;

  return {
    rawText: raw.rawText,
    sources,
    piiEntries: raw.piiEntries,
    piiEnabled: raw.piiEnabled,
    maskUrls: raw.maskUrls,
    maskNames: raw.maskNames,
    projectTypeOverride,
    analysis,
    verificationMeta,
    source,
    phaseBStatus,
    activeSampleId,
    turns,
    dismissedGapIds,
    askedGapIds,
    loopStatus,
    readyNote,
    questionsError,
    composerText,
    stagedSelections,
    copiedQuestionsSnapshot,
    undo: null,
    revision,
  };
}

/**
 * Load persisted workspace state from `sessionStorage`.
 * Returns `null` during SSR, when missing, or if stored data is invalid.
 */
export function loadSessionState(): WorkspaceState | null {
  if (typeof window === 'undefined') return null;
  try {
    const serialized = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!serialized) return null;
    const parsed: unknown = JSON.parse(serialized);
    return parseWorkspaceState(parsed);
  } catch {
    return null;
  }
}

/**
 * Persist workspace state to `sessionStorage`. Strips `undo` snapshot first
 * (and retries stripped if quota is tight). Safe no-op during SSR.
 */
export function saveSessionState(state: WorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    const withoutUndo = state.undo ? { ...state, undo: null } : state;
    window.sessionStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify(withoutUndo),
    );
  } catch {
    try {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(state, (key, value) =>
          key === 'undo' ? undefined : value,
        ),
      );
    } catch {
      // Ignore storage quota or private-mode security errors
    }
  }
}

/**
 * Remove persisted workspace state from `sessionStorage`. Safe no-op during SSR.
 */
export function clearSessionState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
