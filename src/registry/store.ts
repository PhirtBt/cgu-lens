/**
 * Stockage du registre dans chrome.storage.local (ou toute zone compatible, pour les tests).
 * Des données illisibles ne sont jamais effacées en silence : elles sont mises de côté.
 * Des données d'une version plus récente de l'extension ne sont jamais écrasées.
 */
import { migrateToVersion } from './migrate';
import { emptyRegistry } from './registry';
import type { RegistryData } from './types';
import { validateData } from './validate';

export interface StorageAreaLike {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export const REGISTRY_KEY = 'registry';
export const QUARANTINE_KEY = 'registryQuarantine';

export type LoadWarning = 'quarantined' | 'newer-version';

export class ReadOnlyRegistryError extends Error {
  constructor() {
    super('Registre enregistré par une version plus récente : lecture seule');
    this.name = 'ReadOnlyRegistryError';
  }
}

export class RegistryStore {
  private queue: Promise<unknown> = Promise.resolve();
  private readOnly = false;

  constructor(private readonly area: StorageAreaLike) {}

  async load(): Promise<{ data: RegistryData; warning?: LoadWarning }> {
    const stored = await this.area.get([REGISTRY_KEY]);
    const raw = stored[REGISTRY_KEY];
    if (raw === undefined) return { data: emptyRegistry() };
    const migrated = migrateToVersion(raw);
    if (!migrated.ok && migrated.reason === 'newer-version') {
      this.readOnly = true;
      return { data: emptyRegistry(), warning: 'newer-version' };
    }
    const valid = migrated.ok ? validateData(migrated.data) : null;
    if (valid?.ok) return { data: valid.value };
    const quarantine = await this.area.get([QUARANTINE_KEY]);
    if (quarantine[QUARANTINE_KEY] === undefined) {
      await this.area.set({ [QUARANTINE_KEY]: raw });
    }
    await this.area.remove([REGISTRY_KEY]);
    return { data: emptyRegistry(), warning: 'quarantined' };
  }

  /** Modifications sérialisées : chaque mise à jour relit l'état écrit par la précédente. */
  update(change: (data: RegistryData) => RegistryData): Promise<RegistryData> {
    const run = async (): Promise<RegistryData> => {
      const { data } = await this.load();
      if (this.readOnly) throw new ReadOnlyRegistryError();
      const next = change(data);
      await this.area.set({ [REGISTRY_KEY]: next });
      return next;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** « Tout effacer » : registre et données mises de côté. */
  async clear(): Promise<void> {
    await this.queue.catch(() => undefined);
    await this.area.remove([REGISTRY_KEY, QUARANTINE_KEY]);
    this.readOnly = false;
  }
}
