import { DraftSchema, SourcesSchema, newDraft } from '../brief-draft';
/**
 * SSR-safe `sessionStorage` persistence helpers.
 *
 * Session-only, zero permanent server storage, zero brief text in URLs.
 * Call from client `useEffect` / event handlers only.
 */
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  BriefAnalysisSchema,
  PhaseBStatusSchema,
  ProjectTypeSchema,
  ResponseSourceSchema,
  VerificationMetaSchema,
  isRecord,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import type { WorkspacePaneId, WorkspaceState } from './workspace-reducer';

export const SESSION_STORAGE_KEY = 'briefready.session.v1';

const VALID_PANES = new Set<WorkspacePaneId>(['source', 'brief', 'questions']);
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

function parseAnalysisField(raw: unknown): { ok: true; value: WorkspaceState['analysis'] } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  // Strip legacy synthetic `review: true` questions BEFORE Zod strips unknown keys.
  const candidate =
    isRecord(raw) && Array.isArray(raw.questions)
      ? {
          ...raw,
          questions: raw.questions.filter((q) => !(isRecord(q) && q.review === true)),
        }
      : raw;
  const parsed = BriefAnalysisSchema.safeParse(candidate);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}

function parseUndoSnapshot(raw: unknown): WorkspaceState['undo'] {
  if (!isRecord(raw)) return undefined;
  const parsedAnalysis = parseAnalysisField(raw.analysis);
  if (!parsedAnalysis.ok) return undefined;
  if (raw.verificationMeta !== null && raw.verificationMeta !== undefined) {
    if (!VerificationMetaSchema.safeParse(raw.verificationMeta).success) return undefined;
  }
  if (!Array.isArray(raw.piiEntries) || !raw.piiEntries.every(isValidPiiEntry)) {
    return undefined;
  }
  const parsedSources = SourcesSchema.safeParse(raw.sources);
  const parsedDraft = DraftSchema.safeParse(raw.updateDraft);
  if (!parsedSources.success || !parsedDraft.success) return undefined;
  let phaseBStatus: WorkspaceState['phaseBStatus'] = null;
  if (raw.phaseBStatus !== null && raw.phaseBStatus !== undefined) {
    const parsedStatus = PhaseBStatusSchema.safeParse(raw.phaseBStatus);
    if (!parsedStatus.success) return undefined;
    phaseBStatus = parsedStatus.data;
  }
  return {
    analysis: parsedAnalysis.value,
    verificationMeta:
      raw.verificationMeta !== null && raw.verificationMeta !== undefined
        ? VerificationMetaSchema.parse(raw.verificationMeta)
        : null,
    sources: parsedSources.data.map((s, i) => ({
      ...s,
      label: s.label ?? (i === 0 ? 'Original brief' : `Update ${i}`),
    })),
    piiEntries: raw.piiEntries,
    phaseBStatus,
    updateDraft: parsedDraft.data,
  };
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
    typeof raw.maskNames !== 'boolean' ||
    typeof raw.showMasked !== 'boolean'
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

  const activeItemId =
    typeof raw.activeItemId === 'string' ? raw.activeItemId : null;
  const activeSampleId =
    typeof raw.activeSampleId === 'string' ? raw.activeSampleId : null;
  const activePane: WorkspacePaneId =
    typeof raw.activePane === 'string' &&
    VALID_PANES.has(raw.activePane as WorkspacePaneId)
      ? (raw.activePane as WorkspacePaneId)
      : 'source';

  const parsedSources = SourcesSchema.safeParse(raw.sources).data;
  const migratedSources = parsedSources
    ? parsedSources.map((s, i) => ({
        ...s,
        label: s.label ?? (i === 0 ? 'Original brief' : `Update ${i}`),
      }))
    : [{ id: 'original', label: 'Original brief', text: raw.rawText }];

  const undo = parseUndoSnapshot(raw.undo);
  return {
    revision:
      typeof raw.revision === 'number' && Number.isSafeInteger(raw.revision)
        ? raw.revision
        : 0,
    updateDraft: DraftSchema.safeParse(raw.updateDraft).data ?? newDraft(),
    sources: migratedSources,
    ...(undo ? { undo } : {}),
    rawText: raw.rawText,
    piiEntries: raw.piiEntries,
    piiEnabled: raw.piiEnabled,
    maskUrls: raw.maskUrls,
    maskNames: raw.maskNames,
    showMasked: raw.showMasked,
    projectTypeOverride,
    analysis,
    verificationMeta,
    source,
    phaseBStatus,
    activeItemId,
    activePane,
    activeSampleId,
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
 * Persist workspace state to `sessionStorage`. Safe no-op during SSR or quota failure.
 */
export function saveSessionState(state: WorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Retry without the undo snapshot if sessionStorage quota is tight.
    try {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(state, (key, value) => (key === 'undo' ? undefined : value)),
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
