import { describe, expect, it } from 'vitest';
import {
  cleanUrl,
  extensionObservations,
  oauthObservation,
  permissionObservations,
  sharingObservation,
  signInClickObservation,
  termsAcceptanceObservation,
  type ExtensionInfoLike,
} from '../../../src/registry/collect';
import { COOKIE_DB_INFO, classifyCookie, cookieObservations } from '../../../src/registry/cookies';
import {
  cookieIntrusiveness,
  extensionIntrusiveness,
  oauthIntrusiveness,
  permissionIntrusiveness,
} from '../../../src/registry/grid';
import {
  OAUTH_PROVIDERS,
  REVOCATION_PAGES_VERIFIED_ON,
  detectOAuthRequest,
  signInProvider,
} from '../../../src/registry/providers';
import hostile from '../../fixtures/inputs/hostile-urls.json';

const AT = '2026-12-16T18:00:00.000Z';

describe('cookies (Open Cookie Database)', () => {
  it('provient du commit épinglé de la base', () => {
    expect(COOKIE_DB_INFO.commit).toBe('f4c74cb948703ec7392f541c75812b6ed97a3512');
    expect(COOKIE_DB_INFO.license).toBe('Apache-2.0');
    expect(COOKIE_DB_INFO.names).toBeGreaterThan(1500);
  });

  it('classe les cookies connus par leur nom exact', () => {
    expect(classifyCookie('_ga')).toEqual({ category: 'analytics', reliability: 'exact' });
    expect(classifyCookie('_fbp')).toEqual({ category: 'advertising', reliability: 'exact' });
    expect(classifyCookie('IDE')).toEqual({ category: 'advertising', reliability: 'exact' });
    expect(classifyCookie('PHPSESSID')).toEqual({ category: 'essential', reliability: 'exact' });
    expect(classifyCookie('OptanonConsent')).toEqual({
      category: 'essential',
      reliability: 'exact',
    });
  });

  it('reconnaît les motifs, mais pas un préfixe trop court', () => {
    expect(classifyCookie('_hjSessionUser_123456').reliability).toBe('pattern');
    expect(classifyCookie('_ga_ABC123XYZ')).toEqual({
      category: 'analytics',
      reliability: 'pattern',
    });
    expect(classifyCookie('SRmon_cookie')).toEqual({ category: 'unknown', reliability: 'unknown' });
  });

  it('ne devine rien pour un nom inconnu', () => {
    expect(classifyCookie('preference_maison_42')).toEqual({
      category: 'unknown',
      reliability: 'unknown',
    });
  });

  it('regroupe par site et par catégorie, avec la fiabilité la plus faible du groupe', () => {
    const observations = cookieObservations(
      [
        { name: '_ga', domain: '.exemple.fr' },
        { name: '_ga_ABC123', domain: 'www.exemple.fr' },
        { name: '_fbp', domain: '.exemple.fr' },
        { name: 'maison', domain: 'exemple.fr' },
        { name: '_ga', domain: '.autre.fr' },
      ],
      AT,
    );
    const summary = observations.map((o) => [
      o.site,
      o.key,
      o.details?.count,
      o.details?.reliability,
      o.intrusiveness,
    ]);
    expect(summary).toEqual([
      ['exemple.fr', 'analytics', 2, 'pattern', 2],
      ['exemple.fr', 'advertising', 1, 'exact', 3],
      ['exemple.fr', 'unknown', 1, 'unknown', 2],
      ['autre.fr', 'analytics', 1, 'exact', 2],
    ]);
    expect(observations.every((o) => o.confidence === 'certain')).toBe(true);
  });
});

describe('grille d’intrusivité', () => {
  it('suit la grille documentée', () => {
    expect(cookieIntrusiveness('essential')).toBe(1);
    expect(cookieIntrusiveness('analytics')).toBe(2);
    expect(cookieIntrusiveness('unknown')).toBe(2);
    expect(cookieIntrusiveness('advertising')).toBe(3);
    expect(permissionIntrusiveness('camera')).toBe(4);
    expect(permissionIntrusiveness('geolocation')).toBe(3);
    expect(permissionIntrusiveness('notifications')).toBe(2);
    expect(permissionIntrusiveness('idle-detection')).toBe(2);
    expect(permissionIntrusiveness('inconnue')).toBe(2);
    expect(extensionIntrusiveness(['webRequest'], ['<all_urls>'])).toBe(4);
    expect(extensionIntrusiveness([], ['https://*/*'])).toBe(3);
    expect(extensionIntrusiveness(['history'], [])).toBe(3);
    expect(extensionIntrusiveness(['contextMenus'], ['https://exemple.fr/*'])).toBe(2);
    expect(extensionIntrusiveness(['storage'], [])).toBe(1);
    expect(oauthIntrusiveness([])).toBe(3);
    expect(oauthIntrusiveness(['openid', 'email', 'profile'])).toBe(2);
    expect(oauthIntrusiveness(['https://www.googleapis.com/auth/gmail.readonly'])).toBe(4);
    expect(oauthIntrusiveness(['repo'])).toBe(4);
    expect(oauthIntrusiveness(['read:org'])).toBe(3);
    // Portées réelles de connexion : l'adresse e-mail n'est pas la boîte de réception.
    expect(oauthIntrusiveness(['user:email'])).toBe(2);
    expect(oauthIntrusiveness(['r_emailaddress', 'r_liteprofile'])).toBe(2);
    expect(oauthIntrusiveness(['openid', 'profile', 'offline_access', 'User.Read'])).toBe(3);
    expect(oauthIntrusiveness(['openid', 'Mail.Read'])).toBe(4);
    expect(oauthIntrusiveness(['https://mail.google.com/'])).toBe(4);
    expect(oauthIntrusiveness(['repo_deployment'])).toBe(4);
    expect(oauthIntrusiveness(['read_repository'])).toBe(4);
    expect(oauthIntrusiveness(['adsense.reports.readonly'])).toBe(3);
    expect(oauthIntrusiveness(['files.content.read'])).toBe(4);
  });
});

describe('fournisseurs OAuth', () => {
  it('pointe vers des pages de révocation https vérifiées à une date connue', () => {
    expect(REVOCATION_PAGES_VERIFIED_ON).toBe('2026-12-16');
    expect(OAUTH_PROVIDERS.map((p) => p.id)).toEqual([
      'google',
      'microsoft',
      'meta',
      'apple',
      'github',
      'x',
      'linkedin',
      'slack',
      'discord',
    ]);
    for (const provider of OAUTH_PROVIDERS) expect(provider.revokeUrl).toMatch(/^https:\/\//);
    // LinkedIn n'a pas pu être vérifié : le lien est marqué comme tel.
    expect(OAUTH_PROVIDERS.filter((p) => !p.verified).map((p) => p.id)).toEqual(['linkedin']);
  });

  it('reconnaît les pages d’autorisation et le site demandeur', () => {
    const cases: [string, string, string | null, string[]][] = [
      [
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=1.apps.googleusercontent.com&redirect_uri=https%3A%2F%2Fapp.exemple.fr%2Fauth&scope=openid%20email&response_type=code',
        'google',
        'app.exemple.fr',
        ['openid', 'email'],
      ],
      [
        'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?client_id=x&scope=openid%20profile%20offline_access&redirect_uri=https%3A%2F%2Fmyapplications.microsoft.com%2Fredirect.html',
        'microsoft',
        'myapplications.microsoft.com',
        ['openid', 'profile', 'offline_access'],
      ],
      [
        'https://login.live.com/oauth20_authorize.srf?client_id=x&scope=openId+profile&redirect_uri=https%3a%2f%2faccount.live.com%2fauth%2fredirect',
        'microsoft',
        'account.live.com',
        ['openId', 'profile'],
      ],
      [
        'https://www.facebook.com/v19.0/dialog/oauth?client_id=1&redirect_uri=https%3A%2F%2Fjeu.exemple.com%2Fcb&scope=email,public_profile',
        'meta',
        'jeu.exemple.com',
        ['email', 'public_profile'],
      ],
      [
        'https://github.com/login/oauth/authorize?client_id=Iv1&scope=repo%20read:org',
        'github',
        null,
        ['repo', 'read:org'],
      ],
      [
        'https://slack.com/oauth/v2/authorize?client_id=1&scope=chat:write&user_scope=channels:history&redirect_uri=https%3A%2F%2Fbot.exemple.io%2Fslack',
        'slack',
        'bot.exemple.io',
        ['chat:write', 'channels:history'],
      ],
      [
        'https://discord.com/oauth2/authorize?client_id=1&scope=identify+guilds.join&redirect_uri=https%3A%2F%2Fserveur.exemple.gg%2Fcb',
        'discord',
        'serveur.exemple.gg',
        ['identify', 'guilds.join'],
      ],
    ];
    for (const [url, provider, site, scopes] of cases) {
      const request = detectOAuthRequest(url);
      expect(request?.provider.id, url).toBe(provider);
      expect(request?.clientSite, url).toBe(site);
      expect(request?.scopes, url).toEqual(scopes);
    }
  });

  it('lit la demande imbriquée dans « continue » et se replie sur la page d’origine', () => {
    const nested = detectOAuthRequest(
      'https://accounts.google.com/signin/oauth/consent?continue=' +
        encodeURIComponent(
          'https://accounts.google.com/o/oauth2/auth?redirect_uri=https://photo.exemple.fr/cb&scope=profile',
        ),
    );
    expect(nested?.clientSite).toBe('photo.exemple.fr');
    const fromReferrer = detectOAuthRequest(
      'https://github.com/login/oauth/authorize?client_id=1',
      'https://outil.exemple.dev/connexion',
    );
    expect(fromReferrer?.clientSite).toBe('outil.exemple.dev');
  });

  it('ignore les pages qui ne sont pas des autorisations', () => {
    expect(
      detectOAuthRequest(
        'https://accounts.google.com/v3/signin/identifier?continue=https://myaccount.google.com/',
      ),
    ).toBeNull();
    expect(detectOAuthRequest('http://github.com/login/oauth/authorize?client_id=1')).toBeNull();
    expect(detectOAuthRequest('https://exemple.fr/login/oauth/authorize')).toBeNull();
    expect(detectOAuthRequest('pas une adresse')).toBeNull();
  });

  it('reconnaît les boutons « Se connecter avec… »', () => {
    expect(signInProvider('Se connecter avec Google')).toBe('google');
    expect(signInProvider('Continuer avec  Apple')).toBe('apple');
    expect(signInProvider('Sign in with Facebook')).toBe('meta');
    expect(signInProvider('Continue with X')).toBe('x');
    expect(signInProvider('Se connecter')).toBeNull();
    expect(signInProvider('Google Maps')).toBeNull();
  });
});

describe('conversion des relevés', () => {
  it('ne garde aucun paramètre d’adresse', () => {
    expect(cleanUrl('https://exemple.fr/cb?code=SECRET&state=1#token')).toBe(
      'https://exemple.fr/cb',
    );
    expect(cleanUrl(hostile.scriptUrl)).toBeNull();
    expect(cleanUrl(hostile.dataUrl)).toBeNull();
  });

  it('liste les extensions sauf elle-même et les thèmes', () => {
    const base: ExtensionInfoLike = {
      id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      name: 'Bloqueur',
      enabled: true,
      type: 'extension',
      installType: 'normal',
      mayDisable: true,
      permissions: ['webRequest', 'storage'],
      hostPermissions: ['<all_urls>'],
    };
    const observations = extensionObservations(
      [
        base,
        { ...base, id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'Thème', type: 'theme' },
        { ...base, id: 'cccccccccccccccccccccccccccccccc', name: 'Moi' },
      ],
      'cccccccccccccccccccccccccccccccc',
      AT,
    );
    expect(observations.map((o) => [o.label, o.intrusiveness, o.confidence])).toEqual([
      ['Bloqueur', 4, 'certain'],
    ]);
  });

  it('n’inscrit que les permissions accordées après une demande de Chrome', () => {
    const observations = permissionObservations(
      'https://visio.exemple.net',
      [
        { name: 'camera', state: 'granted' },
        { name: 'microphone', state: 'prompt' },
        { name: 'geolocation', state: 'denied' },
        { name: 'inconnue', state: 'granted' },
        // Accordées d'office par Chrome, sans demande : ce ne sont pas des consentements.
        { name: 'accelerometer', state: 'granted' },
        { name: 'background-sync', state: 'granted' },
        { name: 'payment-handler', state: 'granted' },
        { name: 'storage-access', state: 'granted' },
      ],
      AT,
    );
    expect(observations.map((o) => [o.site, o.key, o.intrusiveness, o.details])).toEqual([
      ['visio.exemple.net', 'camera', 4, { origin: 'https://visio.exemple.net' }],
    ]);
  });

  it('note les connexions OAuth comme probables et ignore un site inconnu', () => {
    const request = detectOAuthRequest(
      'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fapp.exemple.fr%2Fcb&scope=openid',
    );
    if (!request) throw new Error('demande non reconnue');
    expect(oauthObservation(request, AT)).toMatchObject({
      confidence: 'probable',
      site: 'app.exemple.fr',
      key: 'google',
      intrusiveness: 2,
    });
    expect(oauthObservation({ ...request, clientSite: null }, AT)).toBeNull();
    expect(signInClickObservation('https://app.exemple.fr/login', 'github', AT)).toMatchObject({
      confidence: 'probable',
      intrusiveness: 3,
      details: { via: 'sign-in-button' },
    });
  });

  it('relève un partage de données seulement quand l’analyse le signale', () => {
    expect(
      sharingObservation(
        'https://exemple.fr/confidentialite?utm=1',
        ['liability-limitation'],
        'Politique',
        AT,
      ),
    ).toBeNull();
    expect(
      sharingObservation(
        'https://exemple.fr/confidentialite?utm=1',
        ['partner-sharing', 'data-sale-sharing'],
        'Politique',
        AT,
      ),
    ).toMatchObject({
      intrusiveness: 4,
      confidence: 'probable',
      details: {
        rules: ['data-sale-sharing', 'partner-sharing'],
        document: 'https://exemple.fr/confidentialite',
      },
    });
  });

  it('relève une acceptation de CGU comme probable', () => {
    expect(
      termsAcceptanceObservation(
        'https://exemple.fr/inscription',
        'https://exemple.fr/cgu?v=2',
        AT,
      ),
    ).toMatchObject({
      type: 'terms-acceptance',
      confidence: 'probable',
      details: { terms: 'https://exemple.fr/cgu' },
    });
  });
});
