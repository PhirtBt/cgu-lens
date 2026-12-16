/**
 * Conversion des relevés (API du navigateur, page, analyse) en observations du registre.
 * Fonctions pures : les appels aux API Chrome sont faits par le service worker et la page.
 */
import {
  PERMISSION_INTRUSIVENESS,
  TERMS_ACCEPTANCE_INTRUSIVENESS,
  dataSharingIntrusiveness,
  extensionIntrusiveness,
  oauthIntrusiveness,
  permissionIntrusiveness,
} from './grid';
import type { OAuthRequest, ProviderId } from './providers';
import { providerById } from './providers';
import { normalizeSite, type Observation } from './registry';

/** Adresse sans paramètres ni fragment : rien de personnel n'est conservé (jetons, codes). */
export function cleanUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.origin}${url.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

/** Sous-ensemble de chrome.management.ExtensionInfo utilisé ici. */
export interface ExtensionInfoLike {
  id: string;
  name: string;
  enabled: boolean;
  type: string;
  installType: string;
  mayDisable: boolean;
  permissions: string[];
  hostPermissions: string[];
}

export function extensionObservations(
  infos: readonly ExtensionInfoLike[],
  selfId: string,
  at: string,
): Observation[] {
  return infos
    .filter((info) => info.id !== selfId && info.type !== 'theme')
    .map((info) => ({
      type: 'extension' as const,
      site: info.id,
      key: 'installed',
      label: info.name,
      confidence: 'certain' as const,
      intrusiveness: extensionIntrusiveness(info.permissions, info.hostPermissions),
      details: {
        enabled: info.enabled,
        installType: info.installType,
        mayDisable: info.mayDisable,
        permissions: info.permissions.slice(0, 50),
        hostPermissions: info.hostPermissions.slice(0, 50),
      },
      at,
    }));
}

export interface PermissionState {
  name: string;
  state: 'granted' | 'denied' | 'prompt';
}

/** Seules les permissions accordées sont des autorisations à inscrire au registre. */
export function permissionObservations(
  origin: string,
  states: readonly PermissionState[],
  at: string,
): Observation[] {
  const site = normalizeSite(origin);
  const cleanOrigin = cleanUrl(origin);
  if (site === null || cleanOrigin === null) return [];
  return states
    .filter((entry) => entry.state === 'granted' && entry.name in PERMISSION_INTRUSIVENESS)
    .map((entry) => ({
      type: 'site-permission' as const,
      site,
      key: entry.name,
      label: entry.name,
      confidence: 'certain' as const,
      intrusiveness: permissionIntrusiveness(entry.name),
      details: { origin: new URL(cleanOrigin).origin },
      at,
    }));
}

/** Page d'autorisation vue : connexion probable, jamais certaine (l'utilisateur a pu refuser). */
export function oauthObservation(request: OAuthRequest, at: string): Observation | null {
  if (request.clientSite === null) return null;
  return {
    type: 'oauth',
    site: request.clientSite,
    key: request.provider.id,
    label: request.provider.name,
    confidence: 'probable',
    intrusiveness: oauthIntrusiveness(request.scopes),
    details: { via: 'authorize-page', scopes: request.scopes },
    at,
  };
}

/** Clic de l'utilisateur sur « Se connecter avec… » : connexion probable, portées inconnues. */
export function signInClickObservation(
  pageUrl: string,
  providerId: ProviderId,
  at: string,
): Observation | null {
  const provider = providerById(providerId);
  if (!provider) return null;
  return {
    type: 'oauth',
    site: pageUrl,
    key: provider.id,
    label: provider.name,
    confidence: 'probable',
    intrusiveness: oauthIntrusiveness([]),
    details: { via: 'sign-in-button' },
    at,
  };
}

/** Règles de l'analyse qui signalent un partage des données avec des tiers. */
export const SHARING_RULES: readonly string[] = [
  'data-sale-sharing',
  'partner-sharing',
  'cross-site-tracking',
];

export function sharingObservation(
  documentUrl: string,
  ruleIds: readonly string[],
  title: string,
  at: string,
): Observation | null {
  const rules = SHARING_RULES.filter((rule) => ruleIds.includes(rule));
  const url = cleanUrl(documentUrl);
  if (rules.length === 0 || url === null) return null;
  return {
    type: 'data-sharing',
    site: url,
    key: 'document',
    label: title.slice(0, 200),
    confidence: 'probable',
    intrusiveness: dataSharingIntrusiveness(rules),
    details: { rules, document: url },
    at,
  };
}

/** L'utilisateur a coché lui-même la case des CGU : acceptation probable (envoi non vérifié). */
export function termsAcceptanceObservation(
  pageUrl: string,
  termsUrl: string | null,
  at: string,
): Observation {
  const details: Record<string, string> = {};
  const cleanTerms = termsUrl === null ? null : cleanUrl(termsUrl);
  if (cleanTerms !== null) details.terms = cleanTerms;
  return {
    type: 'terms-acceptance',
    site: pageUrl,
    key: 'terms',
    label: cleanTerms ?? '',
    confidence: 'probable',
    intrusiveness: TERMS_ACCEPTANCE_INTRUSIVENESS,
    details,
    at,
  };
}
