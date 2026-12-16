/**
 * Registre des autorisations : types du schéma de données (version 1).
 * Le schéma JSON équivalent est dans schemas/registry-export.schema.json.
 */
export const REGISTRY_SCHEMA_VERSION = 1;
export const EXPORT_FORMAT = 'cgu-lens-registry';

export const ENTRY_TYPES = [
  'cookies',
  'site-permission',
  'oauth',
  'data-sharing',
  'terms-acceptance',
  'extension',
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** auto : relevé par l'extension ; imported : importé d'un fichier ; manual : saisi à la main. */
export const ENTRY_SOURCES = ['auto', 'imported', 'manual'] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

/**
 * certain : constaté par une API du navigateur ; probable : déduit d'indices (jamais plus pour
 * une connexion OAuth) ; declared : déclaré par l'utilisateur.
 */
export const CONFIDENCES = ['certain', 'probable', 'declared'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** Grille d'intrusivité documentée dans docs/REGISTRY.md (1 faible … 4 très élevée). */
export const INTRUSIVENESS_LEVELS = [1, 2, 3, 4] as const;
export type Intrusiveness = (typeof INTRUSIVENESS_LEVELS)[number];

export type DetailValue = string | number | boolean | string[];
export type Details = Record<string, DetailValue>;

export interface RegistryEntry {
  /** `${type}|${site}|${key}` : une seule entrée par autorisation. */
  id: string;
  type: EntryType;
  /** Nom d'hôte sans « www. » ; pour une extension, son identifiant. */
  site: string;
  /** Ce qui distingue deux autorisations du même type sur un site (catégorie, permission…). */
  key: string;
  /** Description neutre (noms de cookies, nom du fournisseur, de l'extension, du document…). */
  label: string;
  firstSeen: string;
  lastSeen: string;
  source: EntrySource;
  confidence: Confidence;
  intrusiveness: Intrusiveness;
  details: Details;
  note?: string;
}

export interface RegistryData {
  schemaVersion: number;
  entries: RegistryEntry[];
}

export interface RegistryExport {
  format: typeof EXPORT_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  entries: RegistryEntry[];
}

export const LIMITS = {
  entries: 10_000,
  site: 253,
  key: 200,
  label: 200,
  note: 1000,
  detailString: 500,
  detailArray: 50,
  detailArrayItem: 200,
  detailKeys: 20,
} as const;
