/**
 * Révocation : supprimer des cookies, désactiver une extension (avec confirmation), ou ouvrir
 * la page où l'utilisateur retire l'accès lui-même. L'action est toujours recalculée à partir
 * du type d'entrée, jamais reprise d'un fichier importé.
 */
import { classifyCookie } from './cookies';
import { providerById } from './providers';
import type { RegistryEntry } from './types';

export type RevokeAction =
  | { kind: 'cookies'; domain: string; category: string }
  | { kind: 'extension'; extensionId: string }
  | { kind: 'page'; url: string; menuPath?: string }
  | { kind: 'none'; advice: 'contact-site' | 'not-revocable' };

/** Réglages du site dans Chrome (permissions, cookies) : page ouverte dans un nouvel onglet. */
export function siteSettingsUrl(origin: string): string {
  return `chrome://settings/content/siteDetails?site=${encodeURIComponent(origin)}`;
}

export function revokeActionFor(entry: RegistryEntry): RevokeAction {
  switch (entry.type) {
    case 'cookies':
      return { kind: 'cookies', domain: entry.site, category: entry.key };
    case 'extension':
      return /^[a-p]{32}$/.test(entry.site)
        ? { kind: 'extension', extensionId: entry.site }
        : { kind: 'none', advice: 'not-revocable' };
    case 'site-permission': {
      const origin = typeof entry.details.origin === 'string' ? entry.details.origin : '';
      const safeOrigin = /^https?:\/\/[^/]+$/.test(origin) ? origin : `https://${entry.site}`;
      return { kind: 'page', url: siteSettingsUrl(safeOrigin) };
    }
    case 'oauth': {
      const provider = providerById(entry.key);
      if (!provider) return { kind: 'none', advice: 'contact-site' };
      return provider.menuPath === undefined
        ? { kind: 'page', url: provider.revokeUrl }
        : { kind: 'page', url: provider.revokeUrl, menuPath: provider.menuPath };
    }
    case 'data-sharing':
    case 'terms-acceptance':
      return { kind: 'none', advice: 'contact-site' };
  }
}

export interface CookieRecord {
  name: string;
  domain: string;
  path: string;
  secure: boolean;
  storeId: string;
  partitionKey?: chrome.cookies.CookiePartitionKey;
}

/** API injectées : chrome.* dans l'extension, des doublures dans les tests. */
export interface RevokeApi {
  getAllCookies(domain: string): Promise<CookieRecord[]>;
  removeCookie(details: chrome.cookies.CookieDetails): Promise<unknown>;
  disableExtension(id: string): Promise<void>;
  openTab(url: string): Promise<unknown>;
}

export type RevokeResult =
  | { ok: true; kind: 'cookies'; removed: number }
  | { ok: true; kind: 'extension' | 'page' }
  | { ok: false; reason: 'not-revocable' | 'contact-site' | 'failed'; message?: string };

function cookieUrl(cookie: CookieRecord): string {
  const host = cookie.domain.replace(/^\./, '');
  return `http${cookie.secure ? 's' : ''}://${host}${cookie.path}`;
}

/**
 * Exécute la révocation. Pour une extension, l'interface doit avoir demandé confirmation et
 * appeler cette fonction dans le gestionnaire du clic (geste de l'utilisateur exigé par Chrome).
 */
export async function performRevoke(entry: RegistryEntry, api: RevokeApi): Promise<RevokeResult> {
  const action = revokeActionFor(entry);
  try {
    switch (action.kind) {
      case 'cookies': {
        const cookies = await api.getAllCookies(action.domain);
        let removed = 0;
        for (const cookie of cookies) {
          if (classifyCookie(cookie.name).category !== action.category) continue;
          const details: chrome.cookies.CookieDetails = {
            url: cookieUrl(cookie),
            name: cookie.name,
            storeId: cookie.storeId,
          };
          if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
          await api.removeCookie(details);
          removed++;
        }
        return { ok: true, kind: 'cookies', removed };
      }
      case 'extension':
        await api.disableExtension(action.extensionId);
        return { ok: true, kind: 'extension' };
      case 'page':
        await api.openTab(action.url);
        return { ok: true, kind: 'page' };
      case 'none':
        return { ok: false, reason: action.advice };
    }
  } catch (error) {
    return {
      ok: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
