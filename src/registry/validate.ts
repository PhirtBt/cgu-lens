/**
 * Validation des données du registre (stockage et import). Elle suit le schéma JSON
 * schemas/registry-export.schema.json (un test vérifie l'accord des deux) et ajoute deux règles
 * de cohérence que le schéma ne peut pas exprimer : l'identifiant et l'ordre des dates.
 */
import {
  CONFIDENCES,
  ENTRY_SOURCES,
  ENTRY_TYPES,
  EXPORT_FORMAT,
  LIMITS,
  type RegistryData,
  type RegistryEntry,
  type RegistryExport,
} from './types';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SITE = /^[a-z0-9.\-[\]:]+$/;
const ENTRY_KEYS = new Set([
  'id',
  'type',
  'site',
  'key',
  'label',
  'firstSeen',
  'lastSeen',
  'source',
  'confidence',
  'intrusiveness',
  'details',
  'note',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));
}

function boundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

function checkDetails(value: unknown, path: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${path} : objet attendu`);
    return;
  }
  const keys = Object.keys(value);
  if (keys.length > LIMITS.detailKeys) errors.push(`${path} : trop de champs`);
  for (const key of keys) {
    const item = value[key];
    const itemPath = `${path}.${key}`;
    if (typeof item === 'string') {
      if (item.length > LIMITS.detailString) errors.push(`${itemPath} : texte trop long`);
    } else if (typeof item === 'number') {
      if (!Number.isFinite(item)) errors.push(`${itemPath} : nombre invalide`);
    } else if (Array.isArray(item)) {
      if (item.length > LIMITS.detailArray) errors.push(`${itemPath} : liste trop longue`);
      if (!item.every((element) => boundedString(element, 0, LIMITS.detailArrayItem))) {
        errors.push(`${itemPath} : liste de textes attendue`);
      }
    } else if (typeof item !== 'boolean') {
      errors.push(`${itemPath} : type non autorisé`);
    }
  }
}

export function checkEntry(value: unknown, path: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${path} : objet attendu`);
    return;
  }
  for (const key of Object.keys(value)) {
    if (!ENTRY_KEYS.has(key)) errors.push(`${path}.${key} : champ inconnu`);
  }
  const { id, type, site, key, label, firstSeen, lastSeen, source, confidence } = value;
  if (!oneOf(ENTRY_TYPES, type)) errors.push(`${path}.type : valeur inconnue`);
  if (!boundedString(site, 1, LIMITS.site) || !SITE.test(site)) {
    errors.push(`${path}.site : nom d'hôte invalide`);
  }
  if (!boundedString(key, 1, LIMITS.key)) errors.push(`${path}.key : texte attendu`);
  if (!boundedString(label, 0, LIMITS.label)) errors.push(`${path}.label : texte attendu`);
  if (!isDate(firstSeen)) errors.push(`${path}.firstSeen : date ISO 8601 (UTC) attendue`);
  if (!isDate(lastSeen)) errors.push(`${path}.lastSeen : date ISO 8601 (UTC) attendue`);
  if (!oneOf(ENTRY_SOURCES, source)) errors.push(`${path}.source : valeur inconnue`);
  if (!oneOf(CONFIDENCES, confidence)) errors.push(`${path}.confidence : valeur inconnue`);
  if (type === 'oauth' && confidence === 'certain') {
    errors.push(`${path}.confidence : une connexion OAuth n'est jamais certaine`);
  }
  if (![1, 2, 3, 4].includes(value.intrusiveness as number)) {
    errors.push(`${path}.intrusiveness : entier de 1 à 4 attendu`);
  }
  checkDetails(value.details, `${path}.details`, errors);
  if (value.note !== undefined && !boundedString(value.note, 0, LIMITS.note)) {
    errors.push(`${path}.note : texte trop long`);
  }
  // Règles de cohérence absentes du schéma JSON.
  if (typeof type === 'string' && typeof site === 'string' && typeof key === 'string') {
    if (id !== `${type}|${site}|${key}`)
      errors.push(`${path}.id : incohérent avec type, site et clé`);
  } else if (typeof id !== 'string') {
    errors.push(`${path}.id : texte attendu`);
  }
  if (isDate(firstSeen) && isDate(lastSeen) && Date.parse(firstSeen) > Date.parse(lastSeen)) {
    errors.push(`${path} : firstSeen postérieur à lastSeen`);
  }
}

function checkEntries(value: unknown, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push('entries : liste attendue');
    return;
  }
  if (value.length > LIMITS.entries) errors.push('entries : trop d’entrées');
  const ids = new Set<unknown>();
  value.forEach((entry: unknown, index) => {
    checkEntry(entry, `entries[${index}]`, errors);
    const id = isRecord(entry) ? entry.id : undefined;
    if (ids.has(id)) errors.push(`entries[${index}].id : doublon`);
    ids.add(id);
  });
}

export function validateExport(value: unknown): ValidationResult<RegistryExport> {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ['objet attendu'] };
  for (const key of Object.keys(value)) {
    if (!['format', 'schemaVersion', 'exportedAt', 'entries'].includes(key)) {
      errors.push(`${key} : champ inconnu`);
    }
  }
  if (value.format !== EXPORT_FORMAT) errors.push('format : fichier qui n’est pas un registre');
  if (!Number.isInteger(value.schemaVersion) || (value.schemaVersion as number) < 1) {
    errors.push('schemaVersion : entier positif attendu');
  }
  if (!isDate(value.exportedAt)) errors.push('exportedAt : date ISO 8601 (UTC) attendue');
  checkEntries(value.entries, errors);
  return errors.length === 0
    ? { ok: true, value: value as unknown as RegistryExport }
    : { ok: false, errors };
}

export function validateData(value: unknown): ValidationResult<RegistryData> {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ['objet attendu'] };
  for (const key of Object.keys(value)) {
    if (!['schemaVersion', 'entries'].includes(key)) errors.push(`${key} : champ inconnu`);
  }
  if (!Number.isInteger(value.schemaVersion) || (value.schemaVersion as number) < 1) {
    errors.push('schemaVersion : entier positif attendu');
  }
  checkEntries(value.entries, errors);
  return errors.length === 0
    ? { ok: true, value: value as unknown as RegistryData }
    : { ok: false, errors };
}

/** Garde de type pour les entrées déjà validées. */
export function isEntry(value: unknown): value is RegistryEntry {
  const errors: string[] = [];
  checkEntry(value, 'entry', errors);
  return errors.length === 0;
}
