/**
 * Signatures des plateformes de gestion du consentement (CMP) les plus courantes.
 *
 * Les sélecteurs viennent du balisage public de chaque CMP (identifiants stables visibles dans
 * les pages). Ils servent à trouver le conteneur ; les cases et les boutons sont ensuite traités
 * par la logique générique (consent.ts), identique pour toutes les CMP.
 */
export interface CmpRef {
  id: string;
  name: string;
}

export interface CmpSignature extends CmpRef {
  /** Conteneurs du bandeau ou du centre de préférences dans la page. */
  containers: readonly string[];
  /** Adresse des cadres (iframes) qui hébergent toute l'interface de la CMP. */
  frameUrl?: RegExp;
}

export const CMP_SIGNATURES: readonly CmpSignature[] = [
  {
    id: 'onetrust',
    name: 'OneTrust',
    containers: ['#onetrust-consent-sdk', '#onetrust-banner-sdk', '#onetrust-pc-sdk'],
  },
  {
    id: 'didomi',
    name: 'Didomi',
    containers: ['#didomi-host', '#didomi-notice', '.didomi-popup-container'],
  },
  {
    id: 'cookiebot',
    name: 'Cookiebot',
    containers: ['#CybotCookiebotDialog', '#CookiebotWidget'],
  },
  {
    id: 'axeptio',
    name: 'Axeptio',
    containers: ['#axeptio_overlay', '.axeptio_widget'],
  },
  {
    id: 'usercentrics',
    name: 'Usercentrics',
    containers: ['#usercentrics-root', '#usercentrics-cmp-ui'],
  },
  {
    id: 'trustarc',
    name: 'TrustArc',
    containers: ['#truste-consent-track', '#consent_blackbar', '#trustarc-banner-overlay'],
    frameUrl: /^https:\/\/consent-pref\.trustarc\.com\//i,
  },
  {
    id: 'sourcepoint',
    name: 'Sourcepoint',
    containers: ['[id^="sp_message_container"]'],
    frameUrl: /^https:\/\/[^/]*privacy-mgmt\.com\//i,
  },
  {
    id: 'tarteaucitron',
    name: 'tarteaucitron',
    containers: ['#tarteaucitronRoot'],
  },
  {
    id: 'quantcast',
    name: 'Quantcast Choice',
    containers: ['#qc-cmp2-container', '.qc-cmp2-container'],
  },
];

/** Un seul sélecteur pour tester chaque élément de la page en un appel. */
export const CMP_CONTAINER_SELECTOR = CMP_SIGNATURES.flatMap((s) => s.containers).join(', ');

export function cmpForElement(element: Element): CmpRef | null {
  if (!element.matches(CMP_CONTAINER_SELECTOR)) return null;
  const signature = CMP_SIGNATURES.find((s) => s.containers.some((c) => element.matches(c)));
  return signature ? { id: signature.id, name: signature.name } : null;
}

/** CMP dont l'interface occupe tout le cadre à cette adresse (script de contenu dans l'iframe). */
export function cmpForFrameUrl(url: string): CmpRef | null {
  const signature = CMP_SIGNATURES.find((s) => s.frameUrl?.test(url) === true);
  return signature ? { id: signature.id, name: signature.name } : null;
}

/**
 * Cadre « __tcfapiLocator » imposé par le cadre de transparence et de consentement de l'IAB
 * (TCF v2) : sa présence indique une CMP conforme au TCF, quelle qu'elle soit.
 */
export const TCF_LOCATOR_SELECTOR = 'iframe[name="__tcfapiLocator"]';
