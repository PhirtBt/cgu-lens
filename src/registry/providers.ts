/**
 * Fournisseurs de connexion (OAuth / « Se connecter avec… ») : pages officielles où retirer
 * l'accès d'une application, et reconnaissance des pages d'autorisation.
 *
 * Les adresses de révocation ont été vérifiées le 2026-12-16 (sans se connecter) : chacune mène
 * à la page de connexion du fournisseur, qui renvoie ensuite vers la page indiquée. Le détail
 * des vérifications et les pages d'aide officielles sont dans docs/REGISTRY.md.
 */
export const REVOCATION_PAGES_VERIFIED_ON = '2026-12-16';

export type ProviderId =
  'google' | 'microsoft' | 'meta' | 'apple' | 'github' | 'x' | 'linkedin' | 'slack' | 'discord';

export interface OAuthProvider {
  id: ProviderId;
  name: string;
  /** Page où l'utilisateur retire l'accès (après connexion). */
  revokeUrl: string;
  /** Chemin dans les réglages, quand la page ne mène pas directement à la liste. */
  menuPath?: string;
  /** false : adresse non vérifiée (voir docs/REGISTRY.md). */
  verified: boolean;
  /** Pages d'autorisation : nom d'hôte et chemin. */
  authorize: readonly { host: RegExp; path: RegExp }[];
}

export const OAUTH_PROVIDERS: readonly OAuthProvider[] = [
  {
    id: 'google',
    name: 'Google',
    revokeUrl: 'https://myaccount.google.com/linkedapps',
    verified: true,
    authorize: [
      { host: /^accounts\.google\.com$/, path: /^\/(?:o\/oauth2\/(?:v2\/)?auth|signin\/oauth)/ },
    ],
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    revokeUrl: 'https://account.live.com/consent/Manage',
    menuPath: 'Compte professionnel ou scolaire : https://myapplications.microsoft.com/',
    verified: true,
    authorize: [
      { host: /^login\.microsoftonline\.com$/, path: /^\/[^/]+\/oauth2\/(?:v2\.0\/)?authorize/ },
      { host: /^login\.live\.com$/, path: /^\/oauth20_authorize\.srf/ },
    ],
  },
  {
    id: 'meta',
    name: 'Facebook (Meta)',
    revokeUrl: 'https://www.facebook.com/settings?tab=applications',
    verified: true,
    authorize: [
      { host: /^(?:www|m|web)\.facebook\.com$/, path: /^\/(?:v\d+\.\d+\/)?dialog\/oauth/ },
    ],
  },
  {
    id: 'apple',
    name: 'Apple',
    revokeUrl: 'https://account.apple.com/',
    menuPath: 'Connexion et sécurité › Se connecter avec Apple',
    verified: true,
    authorize: [{ host: /^appleid\.apple\.com$/, path: /^\/auth\/authorize/ }],
  },
  {
    id: 'github',
    name: 'GitHub',
    revokeUrl: 'https://github.com/settings/applications',
    verified: true,
    authorize: [{ host: /^github\.com$/, path: /^\/login\/oauth\/authorize/ }],
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    revokeUrl: 'https://x.com/settings/applications',
    verified: true,
    authorize: [
      { host: /^(?:x|twitter)\.com$/, path: /^\/i\/oauth2\/authorize/ },
      { host: /^api\.(?:x|twitter)\.com$/, path: /^\/oauth\/authorize/ },
    ],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    revokeUrl:
      'https://www.linkedin.com/help/linkedin/answer/a519947/third-party-applications-data-use',
    menuPath: 'Préférences › Confidentialité des données › Services autorisés',
    verified: false,
    authorize: [{ host: /^www\.linkedin\.com$/, path: /^\/oauth\/v2\/authorization/ }],
  },
  {
    id: 'slack',
    name: 'Slack',
    revokeUrl: 'https://my.slack.com/apps/manage',
    menuPath: 'Applications installées (selon les droits de l’espace de travail)',
    verified: true,
    authorize: [
      { host: /^slack\.com$/, path: /^\/(?:oauth\/(?:v2\/)?authorize|openid\/connect\/authorize)/ },
    ],
  },
  {
    id: 'discord',
    name: 'Discord',
    revokeUrl: 'https://discord.com/app',
    menuPath: 'Paramètres utilisateur › Applications autorisées',
    verified: true,
    authorize: [{ host: /^(?:www\.)?discord\.com$/, path: /^\/(?:api\/)?oauth2\/authorize/ }],
  },
];

export function providerById(id: string): OAuthProvider | undefined {
  return OAUTH_PROVIDERS.find((provider) => provider.id === id);
}

export interface OAuthRequest {
  provider: OAuthProvider;
  /** Site qui demande l'accès (adresse de retour), s'il est connu. */
  clientSite: string | null;
  scopes: string[];
}

function paramsOf(url: URL): URLSearchParams[] {
  const all = [url.searchParams];
  // Google place la demande dans un paramètre « continue » pendant la connexion.
  for (const key of ['continue', 'next', 'return_to', 'redirect_after_login']) {
    const nested = url.searchParams.get(key);
    if (!nested) continue;
    try {
      all.push(new URL(nested, url).searchParams);
    } catch {
      // Paramètre qui n'est pas une adresse : ignoré.
    }
  }
  return all;
}

function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.hostname : null;
  } catch {
    return null;
  }
}

/**
 * Reconnaît une page d'autorisation OAuth et en extrait le site demandeur et les portées.
 * Ce n'est qu'un indice : l'utilisateur a pu refuser. Le registre la note donc « probable ».
 */
export function detectOAuthRequest(href: string, referrer = ''): OAuthRequest | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const provider = OAUTH_PROVIDERS.find((candidate) =>
    candidate.authorize.some(
      ({ host, path }) => host.test(url.hostname) && path.test(url.pathname),
    ),
  );
  if (!provider) return null;
  const params = paramsOf(url);
  const get = (name: string): string | null => {
    for (const set of params) {
      const value = set.get(name);
      if (value) return value;
    }
    return null;
  };
  const scopeText = [get('scope'), get('user_scope')]
    .filter((s): s is string => s !== null)
    .join(' ');
  const scopes = [...new Set(scopeText.split(/[\s,+]+/).filter((scope) => scope.length > 0))];
  const referrerHost = hostOf(referrer);
  const clientSite =
    hostOf(get('redirect_uri')) ??
    (referrerHost !== null && !provider.authorize.some(({ host }) => host.test(referrerHost))
      ? referrerHost
      : null);
  return { provider, clientSite, scopes: scopes.slice(0, 50) };
}

const SIGN_IN_WITH =
  /(?:se connecter|connexion|continuer|s['’]inscrire|inscription|sign in|log in|login|continue|sign up)\s+(?:avec|via|with|using|par)\s+(google|microsoft|facebook|meta|apple|github|x|twitter|linkedin|slack|discord)\b/i;

const PROVIDER_OF_WORD: Readonly<Record<string, ProviderId>> = {
  google: 'google',
  microsoft: 'microsoft',
  facebook: 'meta',
  meta: 'meta',
  apple: 'apple',
  github: 'github',
  x: 'x',
  twitter: 'x',
  linkedin: 'linkedin',
  slack: 'slack',
  discord: 'discord',
};

/** Bouton « Se connecter avec Google » (et équivalents) : fournisseur reconnu, ou null. */
export function signInProvider(label: string): ProviderId | null {
  const match = SIGN_IN_WITH.exec(label.replace(/\s+/g, ' '));
  const word = match?.[1]?.toLowerCase();
  return word ? (PROVIDER_OF_WORD[word] ?? null) : null;
}
