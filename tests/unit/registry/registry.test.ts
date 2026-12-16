import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { migrateToVersion, type Migration } from '../../../src/registry/migrate';
import {
  capConfidence,
  emptyRegistry,
  entryId,
  exportRegistry,
  filterEntries,
  mergeImported,
  normalizeSite,
  parseRegistryExport,
  recordObservations,
  removeEntries,
  sanitizeObservations,
  sortEntries,
  type Observation,
} from '../../../src/registry/registry';
import {
  QUARANTINE_KEY,
  REGISTRY_KEY,
  ReadOnlyRegistryError,
  RegistryStore,
  type StorageAreaLike,
} from '../../../src/registry/store';
import type { RegistryData, RegistryEntry } from '../../../src/registry/types';
import { validateData, validateExport } from '../../../src/registry/validate';
import hostile from '../../fixtures/inputs/hostile-urls.json';

const SCHEMA: object = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'schemas', 'registry-export.schema.json'),
    'utf8',
  ),
) as object;
const ajv = new Ajv2020({ allErrors: true, strict: true });
const schemaValidate = ajv.compile(SCHEMA);

const T1 = '2026-12-01T08:00:00.000Z';
const T2 = '2026-12-10T09:30:00.000Z';
const T3 = '2026-12-16T18:45:00.000Z';

function observation(overrides: Partial<Observation> = {}): Observation {
  return {
    type: 'cookies',
    site: 'https://www.exemple.fr/page?x=1',
    key: 'advertising',
    label: '_fbp, _gcl_au',
    confidence: 'certain',
    intrusiveness: 3,
    details: { count: 2, names: ['_fbp', '_gcl_au'], reliability: 'exact' },
    at: T2,
    ...overrides,
  };
}

function sample(): RegistryData {
  return recordObservations(emptyRegistry(), [
    observation(),
    observation({ key: 'analytics', label: '_ga', intrusiveness: 2, at: T1 }),
    observation({
      type: 'oauth',
      site: 'app.exemple.org',
      key: 'google',
      label: 'Google',
      confidence: 'probable',
      intrusiveness: 2,
      details: { via: 'authorize-page', scopes: ['openid', 'email'] },
      at: T3,
    }),
    observation({
      type: 'site-permission',
      site: 'https://visio.exemple.net',
      key: 'camera',
      label: 'camera',
      intrusiveness: 4,
      details: { origin: 'https://visio.exemple.net' },
      at: T1,
    }),
    observation({
      type: 'terms-acceptance',
      site: 'https://boutique.été.fr/inscription',
      key: 'terms',
      label: 'https://boutique.été.fr/cgu',
      confidence: 'probable',
      intrusiveness: 2,
      details: { terms: 'https://boutique.été.fr/cgu' },
      at: T2,
    }),
    observation({
      type: 'extension',
      site: 'abcdefghijklmnopabcdefghijklmnop',
      key: 'installed',
      label: 'Bloqueur de démo',
      intrusiveness: 4,
      details: { enabled: true, permissions: ['webRequest'], hostPermissions: ['<all_urls>'] },
      at: T1,
      source: 'auto',
    }),
    observation({
      type: 'data-sharing',
      site: 'reseau.exemple.com',
      key: 'document',
      label: 'Politique de confidentialité',
      confidence: 'declared',
      intrusiveness: 3,
      source: 'manual',
      note: 'Vu dans les paramètres du compte',
      details: {},
      at: T2,
    }),
  ]);
}

describe('enregistrement et dédoublonnage', () => {
  it('normalise les sites', () => {
    expect(normalizeSite('https://WWW.Exemple.fr/chemin?q=1')).toBe('exemple.fr');
    expect(normalizeSite('.exemple.fr')).toBe('exemple.fr');
    expect(normalizeSite('boutique.été.fr')).toBe('boutique.xn--t-9fab.fr');
    expect(normalizeSite('exemple.fr.')).toBe('exemple.fr');
    expect(normalizeSite(hostile.scriptUrl)).toBeNull();
    expect(normalizeSite(hostile.dataUrl)).toBeNull();
    expect(normalizeSite('')).toBeNull();
  });

  it('ajoute une entrée par autorisation, avec un identifiant stable', () => {
    const data = sample();
    expect(data.entries).toHaveLength(7);
    const ids = data.entries.map((entry) => entry.id);
    expect(ids).toContain(entryId('cookies', 'exemple.fr', 'advertising'));
    expect(ids).toContain(entryId('terms-acceptance', 'boutique.xn--t-9fab.fr', 'terms'));
    expect(validateData(data)).toEqual({ ok: true, value: data });
  });

  it('fusionne deux relevés de la même autorisation', () => {
    const first = recordObservations(emptyRegistry(), [
      observation({ at: T2, confidence: 'probable', intrusiveness: 2, details: { count: 1 } }),
    ]);
    const second = recordObservations(first, [
      observation({ at: T1, intrusiveness: 3, details: { count: 2, names: ['_fbp', '_gcl_au'] } }),
      observation({ at: T3, confidence: 'probable', intrusiveness: 1, details: { count: 3 } }),
    ]);
    expect(second.entries).toHaveLength(1);
    const [entry] = second.entries;
    expect(entry?.firstSeen).toBe(T1);
    expect(entry?.lastSeen).toBe(T3);
    expect(entry?.confidence).toBe('certain');
    expect(entry?.intrusiveness).toBe(3);
    expect(entry?.details).toEqual({ count: 3, names: ['_fbp', '_gcl_au'] });
    expect(entry?.source).toBe('auto');
  });

  it('ne marque jamais une connexion OAuth comme certaine', () => {
    expect(capConfidence('oauth', 'certain')).toBe('probable');
    const data = recordObservations(emptyRegistry(), [
      observation({ type: 'oauth', key: 'github', label: 'GitHub', confidence: 'certain' }),
    ]);
    expect(data.entries[0]?.confidence).toBe('probable');
    const forged = structuredClone(data);
    const entry = forged.entries[0];
    if (!entry) throw new Error('entrée absente');
    entry.confidence = 'certain';
    expect(validateData(forged).ok).toBe(false);
    expect(schemaValidate({ ...exportRegistry(forged, new Date(T3)) })).toBe(false);
  });

  it('ignore une observation sans site valide', () => {
    const data = recordObservations(emptyRegistry(), [observation({ site: 'about:blank' })]);
    expect(data.entries).toEqual([]);
  });

  it('supprime des entrées', () => {
    const data = sample();
    const id = entryId('cookies', 'exemple.fr', 'analytics');
    const next = removeEntries(data, [id]);
    expect(next.entries.map((entry) => entry.id)).not.toContain(id);
    expect(next.entries).toHaveLength(6);
    expect(data.entries).toHaveLength(7);
  });
});

describe('recherche, filtres et tri', () => {
  const entries = sample().entries;

  it('cherche sans tenir compte des accents ni de la casse', () => {
    expect(filterEntries(entries, { text: 'DEMO' }).map((e) => e.label)).toEqual([
      'Bloqueur de démo',
    ]);
    expect(filterEntries(entries, { text: 'parametres compte' }).map((e) => e.site)).toEqual([
      'reseau.exemple.com',
    ]);
    expect(filterEntries(entries, { text: '' })).toHaveLength(7);
  });

  it('filtre par type, source, confiance et intrusivité', () => {
    expect(filterEntries(entries, { types: ['cookies'] })).toHaveLength(2);
    expect(filterEntries(entries, { sources: ['manual'] }).map((e) => e.type)).toEqual([
      'data-sharing',
    ]);
    expect(
      filterEntries(entries, { confidences: ['probable'] })
        .map((e) => e.type)
        .sort(),
    ).toEqual(['oauth', 'terms-acceptance']);
    expect(
      filterEntries(entries, { minIntrusiveness: 4 })
        .map((e) => e.type)
        .sort(),
    ).toEqual(['extension', 'site-permission']);
    expect(filterEntries(entries, { types: ['cookies'], minIntrusiveness: 3 })).toHaveLength(1);
  });

  it('trie par date, site, type, intrusivité et confiance, de façon stable', () => {
    expect(sortEntries(entries, 'lastSeen', 'desc')[0]?.type).toBe('oauth');
    expect(sortEntries(entries, 'lastSeen', 'asc')[0]?.lastSeen).toBe(T1);
    expect(sortEntries(entries, 'site', 'asc').map((e) => e.site)[0]).toBe(
      'abcdefghijklmnopabcdefghijklmnop',
    );
    expect(
      sortEntries(entries, 'intrusiveness', 'desc')
        .slice(0, 2)
        .map((e) => e.intrusiveness),
    ).toEqual([4, 4]);
    expect(sortEntries(entries, 'confidence', 'desc')[0]?.confidence).toBe('certain');
    const once = sortEntries(entries, 'type', 'asc').map((e) => e.id);
    const twice = sortEntries([...entries].reverse(), 'type', 'asc').map((e) => e.id);
    expect(twice).toEqual(once);
  });
});

describe('export et import', () => {
  it('produit un export conforme au schéma JSON versionné', () => {
    const exported = exportRegistry(sample(), new Date(T3));
    expect(exported.format).toBe('cgu-lens-registry');
    expect(exported.schemaVersion).toBe(1);
    const valid = schemaValidate(exported);
    expect(schemaValidate.errors ?? []).toEqual([]);
    expect(valid).toBe(true);
    expect(validateExport(exported).ok).toBe(true);
  });

  it('le validateur du code et le schéma JSON s’accordent sur des exports invalides', () => {
    const base = exportRegistry(sample(), new Date(T3));
    const mutations: [
      string,
      (draft: Record<string, unknown>, entry: Record<string, unknown>) => void,
    ][] = [
      ['format inconnu', (draft) => (draft.format = 'autre')],
      ['version absente', (draft) => delete draft.schemaVersion],
      ['version non entière', (draft) => (draft.schemaVersion = 1.5)],
      ['date non UTC', (draft) => (draft.exportedAt = '2026-12-16 18:45')],
      ['champ inconnu', (draft) => (draft.extra = true)],
      ['type inconnu', (_, entry) => (entry.type = 'password')],
      ['site invalide', (_, entry) => (entry.site = 'Exemple FR')],
      ['clé vide', (_, entry) => (entry.key = '')],
      ['source inconnue', (_, entry) => (entry.source = 'robot')],
      ['intrusivité 5', (_, entry) => (entry.intrusiveness = 5)],
      ['détail objet', (_, entry) => (entry.details = { nested: { a: 1 } })],
      ['note trop longue', (_, entry) => (entry.note = 'x'.repeat(1001))],
      [
        'champ d’entrée inconnu',
        (_, entry) => (entry.revoke = { kind: 'page', url: 'https://evil.invalid' }),
      ],
    ];
    for (const [name, mutate] of mutations) {
      const draft = structuredClone(base) as unknown as Record<string, unknown>;
      const entries = draft.entries as Record<string, unknown>[];
      const entry = entries[0];
      if (!entry) throw new Error('entrée absente');
      mutate(draft, entry);
      expect(schemaValidate(draft), name).toBe(false);
      expect(validateExport(draft).ok, name).toBe(false);
    }
  });

  it('applique en plus les règles de cohérence que le schéma ne peut pas exprimer', () => {
    const base = exportRegistry(sample(), new Date(T3));
    const cases: [string, (entries: RegistryEntry[]) => void][] = [
      ['identifiant incohérent', (entries) => entries[0] && (entries[0].id = 'cookies|autre.fr|x')],
      [
        'identifiants en double',
        (entries) => entries[0] && entries.push(structuredClone(entries[0])),
      ],
      [
        'dates inversées',
        (entries) => entries[0] && (entries[0].firstSeen = '2027-01-01T00:00:00Z'),
      ],
      [
        'date impossible',
        (entries) => entries[0] && (entries[0].lastSeen = '2026-13-45T00:00:00Z'),
      ],
    ];
    for (const [name, mutate] of cases) {
      const draft = structuredClone(base);
      mutate(draft.entries);
      expect(schemaValidate(draft), name).toBe(true);
      expect(validateExport(draft).ok, name).toBe(false);
    }
  });

  it('réimporte un export sans perte, avec la source « importé »', () => {
    const original = sample();
    const text = JSON.stringify(exportRegistry(original, new Date(T3)));
    const parsed = parseRegistryExport(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { data, added, updated } = mergeImported(emptyRegistry(), parsed.entries);
    expect(added).toBe(7);
    expect(updated).toBe(0);
    // Tout est conservé, sauf la source qui devient « importé ».
    const asImported = (entries: RegistryEntry[]) =>
      sortEntries(entries, 'site', 'asc').map((entry) => ({ ...entry, source: 'imported' }));
    expect(sortEntries(data.entries, 'site', 'asc')).toEqual(asImported(original.entries));
    // Réimporter le même fichier ne crée aucun doublon.
    const again = mergeImported(data, parsed.entries);
    expect(again.added).toBe(0);
    expect(again.updated).toBe(7);
    expect(again.data.entries).toHaveLength(7);
  });

  it('refuse un fichier invalide sans rien importer', () => {
    expect(parseRegistryExport('{pas du json')).toEqual({
      ok: false,
      error: 'invalid-json',
      details: [],
    });
    expect(parseRegistryExport('{"entries": []}')).toEqual({
      ok: false,
      error: 'not-a-registry',
      details: [],
    });
    const newer = { ...exportRegistry(sample(), new Date(T3)), schemaVersion: 99 };
    expect(parseRegistryExport(JSON.stringify(newer))).toEqual({
      ok: false,
      error: 'newer-version',
      details: [],
    });
    const broken = exportRegistry(sample(), new Date(T3));
    const entry = broken.entries[3];
    if (!entry) throw new Error('entrée absente');
    (entry as unknown as Record<string, unknown>).intrusiveness = 9;
    const result = parseRegistryExport(JSON.stringify(broken));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('invalid');
      expect(result.details.join(' ')).toContain('entries[3].intrusiveness');
    }
  });
});

describe('migrations du schéma', () => {
  it('laisse passer la version actuelle et refuse une version plus récente', () => {
    const data = sample();
    expect(migrateToVersion(data)).toEqual({ ok: true, data, from: 1 });
    expect(migrateToVersion({ ...data, schemaVersion: 2 })).toEqual({
      ok: false,
      reason: 'newer-version',
      version: 2,
    });
    expect(migrateToVersion([])).toEqual({ ok: false, reason: 'not-an-object' });
    expect(migrateToVersion({ entries: [] })).toEqual({ ok: false, reason: 'missing-version' });
  });

  // Aucune migration réelle n'existe en version 1 : le mécanisme est testé avec des versions fictives.
  const FAKE: Migration[] = [
    {
      from: 1,
      to: 2,
      migrate: (data) => ({ ...data, entries: [], renamed: data.entries }),
    },
    {
      from: 2,
      to: 3,
      migrate: (data) => ({ schemaVersion: 2, entries: data.renamed, migratedTwice: true }),
    },
  ];

  it('enchaîne les migrations jusqu’à la version cible, sans modifier l’original', () => {
    const original = sample();
    const snapshot = structuredClone(original);
    const outcome = migrateToVersion(original, 3, FAKE);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.from).toBe(1);
      expect(outcome.data.schemaVersion).toBe(3);
      expect(outcome.data.entries).toEqual(original.entries);
      expect(outcome.data.migratedTwice).toBe(true);
    }
    expect(original).toEqual(snapshot);
  });

  it('s’arrête si une étape manque', () => {
    expect(migrateToVersion(sample(), 4, FAKE)).toEqual({
      ok: false,
      reason: 'missing-migration',
      version: 3,
    });
  });
});

class MemoryArea implements StorageAreaLike {
  readonly items = new Map<string, unknown>();
  get(keys: string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (this.items.has(key)) out[key] = structuredClone(this.items.get(key));
    }
    return Promise.resolve(out);
  }
  set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) this.items.set(key, structuredClone(value));
    return Promise.resolve();
  }
  remove(keys: string[]): Promise<void> {
    for (const key of keys) this.items.delete(key);
    return Promise.resolve();
  }
}

describe('stockage', () => {
  it('enregistre, relit et sérialise les mises à jour concurrentes', async () => {
    const area = new MemoryArea();
    const store = new RegistryStore(area);
    await Promise.all([
      store.update((data) => recordObservations(data, [observation({ key: 'advertising' })])),
      store.update((data) => recordObservations(data, [observation({ key: 'analytics' })])),
      store.update((data) => recordObservations(data, [observation({ key: 'essential' })])),
    ]);
    const { data, warning } = await store.load();
    expect(warning).toBeUndefined();
    expect(data.entries.map((entry) => entry.key).sort()).toEqual([
      'advertising',
      'analytics',
      'essential',
    ]);
  });

  it('met de côté des données illisibles au lieu de les effacer', async () => {
    const area = new MemoryArea();
    const corrupted = { schemaVersion: 1, entries: [{ id: 'x' }] };
    await area.set({ [REGISTRY_KEY]: corrupted });
    const store = new RegistryStore(area);
    const { data, warning } = await store.load();
    expect(warning).toBe('quarantined');
    expect(data.entries).toEqual([]);
    expect(area.items.get(QUARANTINE_KEY)).toEqual(corrupted);
    expect(area.items.has(REGISTRY_KEY)).toBe(false);
  });

  it('n’écrase jamais un registre d’une version plus récente', async () => {
    const area = new MemoryArea();
    const future = { schemaVersion: 7, entries: [], futureField: true };
    await area.set({ [REGISTRY_KEY]: future });
    const store = new RegistryStore(area);
    expect((await store.load()).warning).toBe('newer-version');
    await expect(store.update((data) => data)).rejects.toBeInstanceOf(ReadOnlyRegistryError);
    expect(area.items.get(REGISTRY_KEY)).toEqual(future);
  });

  it('« Tout effacer » supprime le registre et les données mises de côté', async () => {
    const area = new MemoryArea();
    await area.set({ [QUARANTINE_KEY]: { broken: true }, other: 'réglage conservé' });
    const store = new RegistryStore(area);
    await store.update((data) => recordObservations(data, [observation()]));
    await store.clear();
    expect(area.items.has(REGISTRY_KEY)).toBe(false);
    expect(area.items.has(QUARANTINE_KEY)).toBe(false);
    expect(area.items.get('other')).toBe('réglage conservé');
    expect((await store.load()).data.entries).toEqual([]);
  });
});

describe('relevés reçus d’une page ou du panneau', () => {
  const valid: Observation = {
    type: 'site-permission',
    site: 'visio.exemple.net',
    key: 'camera',
    label: 'camera',
    confidence: 'certain',
    intrusiveness: 4,
    details: { origin: 'https://visio.exemple.net' },
    at: '2026-12-16T18:00:00.000Z',
  };

  it('ne garde que les relevés qui donnent une entrée valide', () => {
    const received: unknown[] = [
      valid,
      null,
      'texte',
      { ...valid, type: 'inconnu' },
      { ...valid, intrusiveness: 9 },
      { ...valid, site: hostile.scriptUrl },
      { ...valid, at: 'hier' },
      { ...valid, details: 'pas un objet' },
      { ...valid, note: 42 },
    ];
    expect(sanitizeObservations(received)).toEqual([valid]);
  });

  it('borne le nombre de relevés traités en une fois', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ ...valid, key: `p${String(index)}` }));
    expect(sanitizeObservations(many, 5)).toHaveLength(5);
  });
});
