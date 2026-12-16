/**
 * Opérations pures sur le registre : enregistrement (avec dédoublonnage), recherche, tri,
 * export et import. Le stockage est dans store.ts, les sources de données dans collect.ts.
 */
import { migrateToVersion } from './migrate';
import {
  EXPORT_FORMAT,
  LIMITS,
  REGISTRY_SCHEMA_VERSION,
  type Confidence,
  type Details,
  type EntrySource,
  type EntryType,
  type Intrusiveness,
  type RegistryData,
  type RegistryEntry,
  type RegistryExport,
} from './types';
import { isEntry, validateExport } from './validate';

export function emptyRegistry(): RegistryData {
  return { schemaVersion: REGISTRY_SCHEMA_VERSION, entries: [] };
}

/** Nom d'hôte normalisé (minuscules, punycode, sans « www. » ni point final), ou null. */
export function normalizeSite(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  let host: string;
  try {
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(`https://${trimmed.replace(/^\.+/, '')}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    host = url.hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '').replace(/^www\./, '');
  return host.length > 0 && host.length <= LIMITS.site ? host : null;
}

export function entryId(type: EntryType, site: string, key: string): string {
  return `${type}|${site}|${key}`;
}

export interface Observation {
  type: EntryType;
  site: string;
  key: string;
  label: string;
  confidence: Confidence;
  intrusiveness: Intrusiveness;
  details?: Details;
  /** Date de l'observation (ISO 8601 UTC). */
  at: string;
  source?: EntrySource;
  note?: string;
}

const CONFIDENCE_RANK: Record<Confidence, number> = { probable: 1, declared: 2, certain: 3 };

/** Une connexion OAuth n'est jamais « certaine » : elle est déduite, au mieux probable. */
export function capConfidence(type: EntryType, confidence: Confidence): Confidence {
  return type === 'oauth' && confidence === 'certain' ? 'probable' : confidence;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function earliest(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

function latest(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function toEntry(observation: Observation, site: string): RegistryEntry {
  const entry: RegistryEntry = {
    id: entryId(observation.type, site, observation.key),
    type: observation.type,
    site,
    key: clip(observation.key, LIMITS.key),
    label: clip(observation.label, LIMITS.label),
    firstSeen: observation.at,
    lastSeen: observation.at,
    source: observation.source ?? 'auto',
    confidence: capConfidence(observation.type, observation.confidence),
    intrusiveness: observation.intrusiveness,
    details: { ...observation.details },
  };
  if (observation.note !== undefined) entry.note = clip(observation.note, LIMITS.note);
  return entry;
}

/**
 * Fusion de deux relevés de la même autorisation : première et dernière dates, confiance et
 * intrusivité les plus fortes, détails les plus récents. La source et la note d'origine restent.
 */
function merge(existing: RegistryEntry, incoming: RegistryEntry): RegistryEntry {
  const confidence =
    CONFIDENCE_RANK[incoming.confidence] > CONFIDENCE_RANK[existing.confidence]
      ? incoming.confidence
      : existing.confidence;
  const merged: RegistryEntry = {
    ...existing,
    label: incoming.label.length > 0 ? incoming.label : existing.label,
    firstSeen: earliest(existing.firstSeen, incoming.firstSeen),
    lastSeen: latest(existing.lastSeen, incoming.lastSeen),
    confidence: capConfidence(existing.type, confidence),
    intrusiveness: Math.max(existing.intrusiveness, incoming.intrusiveness) as Intrusiveness,
    details: { ...existing.details, ...incoming.details },
  };
  if (existing.note === undefined && incoming.note !== undefined) merged.note = incoming.note;
  return merged;
}

/** Enregistre des observations (sans modifier `data`) ; les doublons sont fusionnés. */
export function recordObservations(
  data: RegistryData,
  observations: readonly Observation[],
): RegistryData {
  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  for (const observation of observations) {
    const site =
      observation.type === 'extension' ? observation.site : normalizeSite(observation.site);
    if (site === null || observation.key.length === 0) continue;
    const entry = toEntry(observation, site);
    const existing = byId.get(entry.id);
    byId.set(entry.id, existing ? merge(existing, entry) : entry);
  }
  return {
    schemaVersion: data.schemaVersion,
    entries: [...byId.values()].slice(0, LIMITS.entries),
  };
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasObservationShape(value: unknown): value is Observation {
  if (!isRecordValue(value)) return false;
  const optionalString = (field: unknown) => field === undefined || typeof field === 'string';
  return (
    typeof value.type === 'string' &&
    typeof value.site === 'string' &&
    typeof value.key === 'string' &&
    typeof value.label === 'string' &&
    typeof value.confidence === 'string' &&
    typeof value.intrusiveness === 'number' &&
    typeof value.at === 'string' &&
    (value.details === undefined || isRecordValue(value.details)) &&
    optionalString(value.source) &&
    optionalString(value.note)
  );
}

/**
 * Relevés reçus d'un autre contexte (page, panneau) : seuls sont gardés ceux qui produisent une
 * entrée valide selon le schéma du registre. Les autres sont ignorés, sans erreur.
 */
export function sanitizeObservations(values: readonly unknown[], max = 500): Observation[] {
  const accepted: Observation[] = [];
  for (const value of values.slice(0, max)) {
    if (!hasObservationShape(value)) continue;
    const single = recordObservations(emptyRegistry(), [value]);
    if (single.entries.length === 1 && single.entries.every((entry) => isEntry(entry))) {
      accepted.push(value);
    }
  }
  return accepted;
}

export function removeEntries(data: RegistryData, ids: readonly string[]): RegistryData {
  const remove = new Set(ids);
  return {
    schemaVersion: data.schemaVersion,
    entries: data.entries.filter((entry) => !remove.has(entry.id)),
  };
}

export interface RegistryQuery {
  text?: string;
  types?: readonly EntryType[];
  sources?: readonly EntrySource[];
  confidences?: readonly Confidence[];
  minIntrusiveness?: Intrusiveness;
}

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function filterEntries(
  entries: readonly RegistryEntry[],
  query: RegistryQuery,
): RegistryEntry[] {
  const words = fold(query.text ?? '')
    .split(/\s+/)
    .filter((word) => word.length > 0);
  return entries.filter((entry) => {
    if (query.types && !query.types.includes(entry.type)) return false;
    if (query.sources && !query.sources.includes(entry.source)) return false;
    if (query.confidences && !query.confidences.includes(entry.confidence)) return false;
    if (query.minIntrusiveness !== undefined && entry.intrusiveness < query.minIntrusiveness) {
      return false;
    }
    if (words.length === 0) return true;
    const haystack = fold(`${entry.site} ${entry.key} ${entry.label} ${entry.note ?? ''}`);
    return words.every((word) => haystack.includes(word));
  });
}

export type SortKey = 'lastSeen' | 'firstSeen' | 'site' | 'type' | 'intrusiveness' | 'confidence';
export type SortDirection = 'asc' | 'desc';

function compare(a: RegistryEntry, b: RegistryEntry, key: SortKey): number {
  switch (key) {
    case 'lastSeen':
    case 'firstSeen':
      return Date.parse(a[key]) - Date.parse(b[key]);
    case 'intrusiveness':
      return a.intrusiveness - b.intrusiveness;
    case 'confidence':
      return CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence];
    case 'site':
    case 'type':
      return a[key].localeCompare(b[key]);
  }
}

/** Tri stable ; à égalité, l'ordre est fixé par l'identifiant. */
export function sortEntries(
  entries: readonly RegistryEntry[],
  key: SortKey,
  direction: SortDirection = 'desc',
): RegistryEntry[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => sign * compare(a, b, key) || a.id.localeCompare(b.id));
}

export function exportRegistry(data: RegistryData, now: Date): RegistryExport {
  return {
    format: EXPORT_FORMAT,
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    entries: sortEntries(data.entries, 'site', 'asc'),
  };
}

export type ImportResult =
  | { ok: true; entries: RegistryEntry[]; migratedFrom: number }
  | {
      ok: false;
      error: 'invalid-json' | 'not-a-registry' | 'newer-version' | 'missing-migration' | 'invalid';
      details: string[];
    };

/** Lit un fichier d'export ; rien n'est importé si une seule entrée est invalide. */
export function parseRegistryExport(text: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid-json', details: [] };
  }
  if (
    typeof raw !== 'object' ||
    raw === null ||
    (raw as { format?: unknown }).format !== EXPORT_FORMAT
  ) {
    return { ok: false, error: 'not-a-registry', details: [] };
  }
  const migrated = migrateToVersion(raw);
  if (!migrated.ok) {
    const error =
      migrated.reason === 'newer-version'
        ? 'newer-version'
        : migrated.reason === 'missing-migration'
          ? 'missing-migration'
          : 'invalid';
    return { ok: false, error, details: [] };
  }
  const result = validateExport(migrated.data);
  if (!result.ok) return { ok: false, error: 'invalid', details: result.errors.slice(0, 20) };
  return { ok: true, entries: result.value.entries, migratedFrom: migrated.from };
}

/** Fusionne des entrées importées : elles prennent la source « imported ». */
export function mergeImported(
  data: RegistryData,
  entries: readonly RegistryEntry[],
): { data: RegistryData; added: number; updated: number } {
  const known = new Set(data.entries.map((entry) => entry.id));
  const observations: Observation[] = [];
  let updated = 0;
  for (const entry of entries) {
    if (known.has(entry.id)) updated++;
    const observation: Observation = {
      type: entry.type,
      site: entry.site,
      key: entry.key,
      label: entry.label,
      confidence: entry.confidence,
      intrusiveness: entry.intrusiveness,
      details: entry.details,
      at: entry.firstSeen,
      source: 'imported',
    };
    if (entry.note !== undefined) observation.note = entry.note;
    observations.push(observation, { ...observation, at: entry.lastSeen });
  }
  const next = recordObservations(data, observations);
  return { data: next, added: next.entries.length - data.entries.length, updated };
}
