/**
 * Migrations du schéma du registre. Version actuelle : 1. Aucune migration n'existe encore ;
 * le mécanisme (chaînage, refus d'une version plus récente) est en place et testé avec des
 * versions fictives, pour que la version 2 n'ait qu'à ajouter une entrée à MIGRATIONS.
 */
import { REGISTRY_SCHEMA_VERSION } from './types';

export interface Migration {
  from: number;
  to: number;
  migrate(data: Record<string, unknown>): Record<string, unknown>;
}

export const MIGRATIONS: readonly Migration[] = [];

export type MigrationOutcome =
  | { ok: true; data: Record<string, unknown>; from: number }
  | {
      ok: false;
      reason: 'not-an-object' | 'missing-version' | 'newer-version' | 'missing-migration';
      version?: number;
    };

export function migrateToVersion(
  raw: unknown,
  target: number = REGISTRY_SCHEMA_VERSION,
  migrations: readonly Migration[] = MIGRATIONS,
): MigrationOutcome {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'not-an-object' };
  }
  let data = raw as Record<string, unknown>;
  const from = data.schemaVersion;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) {
    return { ok: false, reason: 'missing-version' };
  }
  if (from > target) return { ok: false, reason: 'newer-version', version: from };
  let version = from;
  while (version < target) {
    const step = migrations.find((migration) => migration.from === version);
    if (!step || step.to <= version) return { ok: false, reason: 'missing-migration', version };
    data = { ...step.migrate(structuredClone(data)), schemaVersion: step.to };
    version = step.to;
  }
  return { ok: true, data, from };
}
