/**
 * Grille d'intrusivité (1 faible … 4 très élevée), documentée dans docs/REGISTRY.md.
 * 1 : nécessaire au service, sans suivi ni donnée sensible.
 * 2 : suivi ou données limités au site ou au compte, ou nature inconnue.
 * 3 : suivi entre sites, partage avec des tiers, position, accès large.
 * 4 : accès à des contenus privés ou à des capteurs (caméra, micro), ou accès large combiné
 *     à des API sensibles.
 */
import type { Intrusiveness } from './types';

export type CookieCategory = 'essential' | 'preferences' | 'analytics' | 'advertising' | 'unknown';

export function cookieIntrusiveness(category: CookieCategory): Intrusiveness {
  switch (category) {
    case 'essential':
    case 'preferences':
      return 1;
    case 'analytics':
    case 'unknown':
      return 2;
    case 'advertising':
      return 3;
  }
}

/**
 * Noms de l'API Permissions (navigator.permissions.query) relevés pour le site courant : seulement
 * ceux que Chrome demande à la personne avant de les accorder, car eux seuls traduisent un
 * consentement. Chrome accorde d'office, sans rien demander, les capteurs de mouvement, le
 * gestionnaire de paiement, la synchronisation et le téléchargement en arrière-plan, le maintien de
 * l'écran allumé, l'accès au stockage dans la page principale et l'écriture dans le presse-papiers :
 * les inscrire ferait croire à une autorisation donnée. « persistent-storage » est accordé selon
 * l'usage du site, sans demande : il n'est pas relevé non plus. Constat sur un profil neuf
 * (tests/e2e/permissions.spec.ts vérifie que chaque nom ci-dessous vaut « prompt » d'office).
 */
export const PERMISSION_INTRUSIVENESS: Readonly<Record<string, Intrusiveness>> = {
  camera: 4,
  microphone: 4,
  geolocation: 3,
  'clipboard-read': 3,
  notifications: 2,
  'idle-detection': 2,
  'window-management': 2,
  'local-fonts': 2,
  midi: 2,
};

export const QUERIED_PERMISSIONS: readonly string[] = Object.keys(PERMISSION_INTRUSIVENESS);

export function permissionIntrusiveness(name: string): Intrusiveness {
  return PERMISSION_INTRUSIVENESS[name] ?? 2;
}

const ALL_SITES = /^(?:<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*|\*:\/\/\*\/|https?:\/\/\*\/)$/;
/** Permissions d'API qui donnent accès à la navigation, aux cookies ou au système. */
const SENSITIVE_APIS = new Set([
  'browsingData',
  'clipboardRead',
  'contentSettings',
  'cookies',
  'debugger',
  'declarativeNetRequestWithHostAccess',
  'desktopCapture',
  'downloads',
  'history',
  'management',
  'nativeMessaging',
  'pageCapture',
  'privacy',
  'proxy',
  'tabCapture',
  'tabs',
  'topSites',
  'userScripts',
  'vpnProvider',
  'webNavigation',
  'webRequest',
  'webRequestBlocking',
]);

export function extensionIntrusiveness(
  permissions: readonly string[],
  hostPermissions: readonly string[],
): Intrusiveness {
  const allSites = hostPermissions.some((pattern) => ALL_SITES.test(pattern));
  const sensitive = permissions.some((permission) => SENSITIVE_APIS.has(permission));
  if (allSites && sensitive) return 4;
  if (allSites || sensitive) return 3;
  if (hostPermissions.length > 0 || permissions.some((p) => p !== 'storage' && p !== 'alarms')) {
    return 2;
  }
  return 1;
}

const BASIC_SCOPES =
  /^(?:openid|profile|email|public_profile|user:email|read:user|identify|name|r_liteprofile|r_basicprofile|r_emailaddress|users\.read|tweet\.read|user\.read|https:\/\/www\.googleapis\.com\/auth\/userinfo\.(?:email|profile))$/i;
/**
 * Accès aux contenus privés ou droit d'écrire. « mail » ne doit pas reconnaître « email » (simple
 * adresse), ni « file » la fin de « profile », ni « repo » le mot « report ».
 */
const SENSITIVE_SCOPES =
  /(?:(?<![a-z])mail|gmail|drive|(?<![a-z])files?\b|calendar|contacts|photos|repo(?![a-z])|repositor|admin|write|delete|full_access|messages|history|notes|sites\.|user_posts|user_photos|pages_|publish|guilds\.join|dm\.|w_member_social|bookmark|workflow|gist)/i;

/**
 * Portées absentes ou inconnues : niveau 3 par prudence. Une connexion qui ne demande que
 * l'identité (nom, adresse, photo de profil) reste au niveau 2 ; « offline_access » prolonge
 * l'accès sans l'élargir et compte donc comme une portée non élémentaire (niveau 3).
 */
export function oauthIntrusiveness(scopes: readonly string[]): Intrusiveness {
  if (scopes.length === 0) return 3;
  if (scopes.every((scope) => BASIC_SCOPES.test(scope))) return 2;
  if (scopes.some((scope) => SENSITIVE_SCOPES.test(scope))) return 4;
  return 3;
}

export const TERMS_ACCEPTANCE_INTRUSIVENESS: Intrusiveness = 2;

export function dataSharingIntrusiveness(ruleIds: readonly string[]): Intrusiveness {
  return ruleIds.includes('data-sale-sharing') ? 4 : 3;
}
