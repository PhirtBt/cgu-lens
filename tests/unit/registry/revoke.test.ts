import { describe, expect, it } from 'vitest';
import {
  emptyRegistry,
  recordObservations,
  type Observation,
} from '../../../src/registry/registry';
import {
  performRevoke,
  revokeActionFor,
  siteSettingsUrl,
  type CookieRecord,
  type RevokeApi,
} from '../../../src/registry/revoke';
import type { RegistryEntry } from '../../../src/registry/types';
import hostile from '../../fixtures/inputs/hostile-urls.json';

const AT = '2026-12-16T18:00:00.000Z';

function entry(observation: Partial<Observation>): RegistryEntry {
  const data = recordObservations(emptyRegistry(), [
    {
      type: 'cookies',
      site: 'exemple.fr',
      key: 'advertising',
      label: '',
      confidence: 'certain',
      intrusiveness: 3,
      at: AT,
      ...observation,
    },
  ]);
  const [first] = data.entries;
  if (!first) throw new Error('entrée non créée');
  return first;
}

class FakeApi implements RevokeApi {
  readonly removed: chrome.cookies.CookieDetails[] = [];
  readonly disabled: string[] = [];
  readonly opened: string[] = [];
  constructor(private readonly cookies: CookieRecord[] = []) {}
  getAllCookies(domain: string): Promise<CookieRecord[]> {
    return Promise.resolve(
      this.cookies.filter((c) => c.domain.replace(/^\./, '').endsWith(domain)),
    );
  }
  removeCookie(details: chrome.cookies.CookieDetails): Promise<unknown> {
    this.removed.push(details);
    return Promise.resolve(details);
  }
  disableExtension(id: string): Promise<void> {
    this.disabled.push(id);
    return Promise.resolve();
  }
  openTab(url: string): Promise<unknown> {
    this.opened.push(url);
    return Promise.resolve(url);
  }
}

describe('actions de révocation', () => {
  it('choisit l’action selon le type d’entrée', () => {
    expect(revokeActionFor(entry({}))).toEqual({
      kind: 'cookies',
      domain: 'exemple.fr',
      category: 'advertising',
    });
    expect(
      revokeActionFor(
        entry({ type: 'extension', site: 'abcdefghijklmnopabcdefghijklmnop', key: 'installed' }),
      ),
    ).toEqual({ kind: 'extension', extensionId: 'abcdefghijklmnopabcdefghijklmnop' });
    expect(
      revokeActionFor(entry({ type: 'oauth', key: 'github', confidence: 'probable' })),
    ).toEqual({
      kind: 'page',
      url: 'https://github.com/settings/applications',
    });
    expect(
      revokeActionFor(entry({ type: 'oauth', key: 'apple', confidence: 'probable' })),
    ).toMatchObject({
      kind: 'page',
      url: 'https://account.apple.com/',
      menuPath: 'Connexion et sécurité › Se connecter avec Apple',
    });
    expect(revokeActionFor(entry({ type: 'data-sharing', key: 'document' }))).toEqual({
      kind: 'none',
      advice: 'contact-site',
    });
  });

  it('ouvre les réglages du site pour une permission, sans jamais reprendre une adresse forgée', () => {
    expect(
      revokeActionFor(
        entry({
          type: 'site-permission',
          key: 'camera',
          details: { origin: 'https://exemple.fr' },
        }),
      ),
    ).toEqual({ kind: 'page', url: siteSettingsUrl('https://exemple.fr') });
    expect(
      revokeActionFor(
        entry({
          type: 'site-permission',
          key: 'camera',
          details: { origin: hostile.scriptOrigin },
        }),
      ),
    ).toEqual({
      kind: 'page',
      url: 'chrome://settings/content/siteDetails?site=https%3A%2F%2Fexemple.fr',
    });
  });
});

describe('exécution de la révocation', () => {
  it('supprime seulement les cookies de la catégorie visée, avec leur adresse et leur partition', async () => {
    const api = new FakeApi([
      { name: '_fbp', domain: '.exemple.fr', path: '/', secure: true, storeId: '0' },
      {
        name: 'IDE',
        domain: 'pub.exemple.fr',
        path: '/ads',
        secure: false,
        storeId: '0',
        partitionKey: { topLevelSite: 'https://exemple.fr' },
      },
      { name: '_ga', domain: '.exemple.fr', path: '/', secure: true, storeId: '0' },
      { name: 'PHPSESSID', domain: 'exemple.fr', path: '/', secure: true, storeId: '0' },
    ]);
    const result = await performRevoke(entry({}), api);
    expect(result).toEqual({ ok: true, kind: 'cookies', removed: 2 });
    expect(api.removed).toEqual([
      { url: 'https://exemple.fr/', name: '_fbp', storeId: '0' },
      {
        url: 'http://pub.exemple.fr/ads',
        name: 'IDE',
        storeId: '0',
        partitionKey: { topLevelSite: 'https://exemple.fr' },
      },
    ]);
  });

  it('désactive une extension et ouvre une page de révocation', async () => {
    const api = new FakeApi();
    await performRevoke(
      entry({ type: 'extension', site: 'abcdefghijklmnopabcdefghijklmnop', key: 'installed' }),
      api,
    );
    await performRevoke(entry({ type: 'oauth', key: 'google', confidence: 'probable' }), api);
    expect(api.disabled).toEqual(['abcdefghijklmnopabcdefghijklmnop']);
    expect(api.opened).toEqual(['https://myaccount.google.com/linkedapps']);
  });

  it('signale un échec sans lever d’exception', async () => {
    const api = new FakeApi();
    api.disableExtension = () => Promise.reject(new Error('Extension gérée par l’administrateur'));
    const result = await performRevoke(
      entry({ type: 'extension', site: 'abcdefghijklmnopabcdefghijklmnop', key: 'installed' }),
      api,
    );
    expect(result).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Extension gérée par l’administrateur',
    });
    expect(
      await performRevoke(
        entry({ type: 'terms-acceptance', key: 'terms', confidence: 'probable' }),
        api,
      ),
    ).toEqual({
      ok: false,
      reason: 'contact-site',
    });
  });
});
