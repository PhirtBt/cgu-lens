/**
 * « Minimum » : en un clic de la personne, les choix les plus protecteurs dans un bandeau de
 * consentement, en gardant l'accès au site.
 *
 * 1. Les finalités non essentielles et les inscriptions commerciales sont décochées (comme les
 *    choix protecteurs ordinaires, annulables une par une).
 * 2. Le bouton de refus du bandeau est activé : « Tout refuser », « Continuer sans accepter »,
 *    « Nécessaires uniquement »… À défaut, « Enregistrer mes choix », seulement si plus aucune
 *    case non essentielle n'est cochée. Si le refus n'existe qu'au second niveau, le bouton
 *    « Paramétrer » est d'abord ouvert (il n'enregistre rien).
 *
 * Gardes (vérifiées par les tests) : jamais « Tout accepter », jamais un achat ou un abonnement,
 * jamais la création d'un compte, jamais la case des CGU, jamais un bouton hors du bandeau, jamais
 * un lien qui quitte la page, jamais un envoi de formulaire d'inscription ou de commande. Rien ne
 * se passe sur un mur de cookies (« accepter ou payer ») : refuser y mène à un paiement.
 *
 * Ce que le site enregistre en réponse (cookies lisibles par la page, stockage local) est relevé
 * avant et après le clic, pour que « Annuler » puisse l'effacer.
 */
import { containsDeep, isHiddenDeep, parentAcrossShadow } from '../shared/dom';
import {
  applyProtectiveDefaults,
  planProtectiveDefaults,
  scanConsent,
  type ButtonInfo,
  type ConsentChange,
  type ConsentScan,
  type FailedToggle,
  type ScanOptions,
} from './consent';
import { ACCOUNT_CREATION, classifyButton, classifyPurpose } from './labels';

export type MinimumStatus =
  /** Refus enregistré par le site (bouton activé). */
  | 'done'
  /** Cases décochées, mais aucun bouton de refus sûr : la personne valide elle-même. */
  | 'needs-user'
  /** Aucun bandeau visible. */
  | 'no-banner'
  /** Mur de cookies : rien n'est fait. */
  | 'cookie-wall';

export interface StorageChange {
  area: 'cookie' | 'local';
  key: string;
  /** Valeur avant le clic (`null` : la clé n'existait pas). */
  before: string | null;
  after: string;
}

export interface MinimumReport {
  status: MinimumStatus;
  changes: ConsentChange[];
  failed: FailedToggle[];
  /** Bouton activé (refus ou enregistrement), `null` si aucun. */
  clicked: ButtonInfo | null;
  /** Le second niveau (« Paramétrer ») a été ouvert pour trouver le refus. */
  openedSettings: boolean;
  /** Le bandeau a disparu après le clic. */
  closed: boolean;
  /** Ce que le site a enregistré en réponse (pour l'annulation). */
  written: StorageChange[];
  /** Cases indispensables laissées actives. */
  kept: string[];
}

export type RefuseGuardReason =
  | 'not-refusal'
  | 'outside-banner'
  | 'purchase'
  | 'account-creation'
  | 'terms'
  | 'leaves-page'
  | 'form-submit'
  | 'hidden';

/** Bouton de refus interdit : la garde refuse avant tout clic. */
export class UnsafeButtonError extends Error {
  readonly reason: RefuseGuardReason;
  constructor(reason: RefuseGuardReason) {
    super(`Bouton refusé : ${reason}`);
    this.name = 'UnsafeButtonError';
    this.reason = reason;
  }
}

const TERMS_LABEL =
  /\b(?:CGU|CGV|conditions générales|terms of (?:service|use)|terms and conditions)\b/i;

/** Un lien qui charge une autre page (un lien « # » ou sans adresse reste dans la page). */
function leavesPage(element: Element): boolean {
  const anchor = element.closest('a[href]');
  if (!anchor) return false;
  const href = anchor.getAttribute('href') ?? '';
  if (href === '' || href.startsWith('#')) return false;
  try {
    const target = new URL(href, element.ownerDocument.URL);
    const here = new URL(element.ownerDocument.URL);
    return target.origin !== here.origin || target.pathname !== here.pathname;
  } catch {
    return true;
  }
}

/** Bouton d'envoi d'un formulaire : son activation enverrait le formulaire. */
function isFormSubmit(element: Element): boolean {
  const tag = element.tagName.toUpperCase();
  if (tag === 'INPUT') {
    const type = (element as HTMLInputElement).type;
    return type === 'submit' || type === 'image';
  }
  return (
    tag === 'BUTTON' &&
    (element as HTMLButtonElement).type === 'submit' &&
    element.closest('form') !== null
  );
}

function insideSignupOrOrderForm(element: Element): boolean {
  const form = element.closest('form');
  if (!form) return false;
  return (
    form.querySelector('input[type="password"]') !== null ||
    Array.from(form.querySelectorAll('input[type="checkbox"]')).some((box) =>
      TERMS_LABEL.test(box.closest('label')?.textContent ?? ''),
    )
  );
}

/**
 * Garde unique avant d'activer un bouton du bandeau : seul un refus (ou un enregistrement de
 * choix déjà protecteurs, ou l'ouverture des paramètres) est admis.
 */
export function assertSafeConsentButton(
  button: ButtonInfo,
  scan: ConsentScan,
  allowed: ReadonlySet<ButtonInfo['kind']>,
): void {
  const { element, label } = button;
  // Le libellé est reclassé ici : la garde ne se fie pas au classement fait plus tôt.
  const kind = classifyButton(label, false);
  if (kind === 'purchase') throw new UnsafeButtonError('purchase');
  if (ACCOUNT_CREATION.test(label)) throw new UnsafeButtonError('account-creation');
  if (TERMS_LABEL.test(label) || classifyPurpose(label, 'form') === 'terms-acceptance') {
    throw new UnsafeButtonError('terms');
  }
  if (!allowed.has(kind) || !allowed.has(button.kind)) throw new UnsafeButtonError('not-refusal');
  if (!scan.containers.some((container) => containsDeep(container.element, element))) {
    throw new UnsafeButtonError('outside-banner');
  }
  if (leavesPage(element)) throw new UnsafeButtonError('leaves-page');
  if (isFormSubmit(element) || insideSignupOrOrderForm(element)) {
    throw new UnsafeButtonError('form-submit');
  }
  if (isHiddenDeep(element)) throw new UnsafeButtonError('hidden');
}

const REFUSE: ReadonlySet<ButtonInfo['kind']> = new Set(['reject-all']);
const SAVE: ReadonlySet<ButtonInfo['kind']> = new Set(['save-choices']);
const SETTINGS: ReadonlySet<ButtonInfo['kind']> = new Set(['settings']);

function bannerButtons(scan: ConsentScan): ButtonInfo[] {
  return scan.buttons.filter((b) =>
    scan.containers.some((container) => containsDeep(container.element, b.element)),
  );
}

function firstSafe(scan: ConsentScan, allowed: ReadonlySet<ButtonInfo['kind']>): ButtonInfo | null {
  for (const candidate of bannerButtons(scan)) {
    if (!allowed.has(candidate.kind)) continue;
    try {
      assertSafeConsentButton(candidate, scan, allowed);
      return candidate;
    } catch (error) {
      if (!(error instanceof UnsafeButtonError)) throw error;
    }
  }
  return null;
}

/** Plus aucune case non essentielle cochée et modifiable : « Enregistrer » vaut refus. */
function allProtective(scan: ConsentScan): boolean {
  return planProtectiveDefaults(scan).length === 0;
}

/**
 * Bouton à activer : un refus, sinon « Enregistrer » si les choix sont déjà tous protecteurs.
 * `null` si aucun bouton sûr n'existe.
 */
export function pickRefusal(scan: ConsentScan): ButtonInfo | null {
  const refuse = firstSafe(scan, REFUSE);
  if (refuse) return refuse;
  const hasToggles = scan.toggles.some(
    (toggle) => toggle.kind === 'non-essential' || toggle.kind === 'marketing-optin',
  );
  return hasToggles && allProtective(scan) ? firstSafe(scan, SAVE) : null;
}

// --- Stockage du site ---------------------------------------------------------------------

export interface StorageSnapshot {
  cookies: Map<string, string>;
  local: Map<string, string>;
}

const MAX_KEYS = 500;

function readCookies(doc: Document): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of doc.cookie.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    map.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
    if (map.size >= MAX_KEYS) break;
  }
  return map;
}

function localStorageOf(doc: Document): Storage | null {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function snapshotStorage(doc: Document): StorageSnapshot {
  const local = new Map<string, string>();
  const storage = localStorageOf(doc);
  if (storage) {
    for (let i = 0; i < Math.min(storage.length, MAX_KEYS); i++) {
      const key = storage.key(i);
      if (key !== null) local.set(key, storage.getItem(key) ?? '');
    }
  }
  return { cookies: readCookies(doc), local };
}

export function diffStorage(before: StorageSnapshot, after: StorageSnapshot): StorageChange[] {
  const changes: StorageChange[] = [];
  for (const [area, map] of [
    ['cookie', after.cookies],
    ['local', after.local],
  ] as const) {
    const previous = area === 'cookie' ? before.cookies : before.local;
    for (const [key, value] of map) {
      const old = previous.get(key);
      if (old !== value) changes.push({ area, key, before: old ?? null, after: value });
    }
  }
  return changes;
}

/** Domaines possibles d'un cookie posé par la page : l'hôte, puis chaque domaine parent. */
function cookieDomains(hostname: string): string[] {
  const parts = hostname.split('.');
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) domains.push(parts.slice(i).join('.'));
  return domains;
}

function cookiePaths(pathname: string): string[] {
  const paths = ['/'];
  const segments = pathname.split('/').filter((s) => s.length > 0);
  for (let i = 1; i <= segments.length; i++) paths.push(`/${segments.slice(0, i).join('/')}`);
  return paths;
}

function expireCookie(doc: Document, key: string): void {
  const url = new URL(doc.URL);
  for (const domain of cookieDomains(url.hostname)) {
    for (const path of cookiePaths(url.pathname)) {
      doc.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}${
        domain ? `; domain=${domain}` : ''
      }`;
    }
  }
}

/**
 * Remet le stockage du site dans l'état d'avant le clic : les clés créées sont effacées, les
 * valeurs modifiées sont rétablies. Renvoie les clés rétablies et celles qui ont résisté
 * (cookie posé par le serveur en HttpOnly, par exemple : illisible et ineffaçable par la page).
 */
export function restoreStorage(
  doc: Document,
  changes: readonly StorageChange[],
): { restored: string[]; failed: string[] } {
  const restored: string[] = [];
  const failed: string[] = [];
  const storage = localStorageOf(doc);
  for (const change of changes) {
    if (change.area === 'local') {
      if (!storage) {
        failed.push(change.key);
        continue;
      }
      if (change.before === null) storage.removeItem(change.key);
      else storage.setItem(change.key, change.before);
      const now = storage.getItem(change.key);
      (now === change.before ? restored : failed).push(change.key);
      continue;
    }
    expireCookie(doc, change.key);
    if (change.before !== null) doc.cookie = `${change.key}=${change.before}; path=/`;
    const now = readCookies(doc).get(change.key) ?? null;
    (now === change.before ? restored : failed).push(change.key);
  }
  return { restored, failed };
}

// --- Déroulé ------------------------------------------------------------------------------

function settle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bannerVisible(scan: ConsentScan): boolean {
  return scan.containers.some(
    (container) => container.element.isConnected && !isHiddenDeep(container.element),
  );
}

/** Rendu transparent par lui-même ou par un ancêtre (bandeau en train de disparaître). */
function transparentDeep(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  for (let current: Element | null = element; current; current = parentAcrossShadow(current)) {
    if (view.getComputedStyle(current).opacity === '0') return true;
  }
  return false;
}

/**
 * Un bandeau est encore affiché : une nouvelle lecture de la page trouve un bandeau visible
 * avec un bouton qui enregistre un choix. L'hôte vide que la CMP laisse dans la page après le
 * choix (Didomi garde « #didomi-host ») ou un bouton flottant « Paramètres » ne comptent pas.
 */
export function bannerShown(doc: Document, options: ScanOptions = {}): boolean {
  const scan = scanConsent(doc, options);
  return scan.containers.some(
    (container) =>
      container.element.isConnected &&
      !isHiddenDeep(container.element) &&
      !transparentDeep(container.element),
  );
}

async function waitUntilClosed(
  doc: Document,
  options: ScanOptions,
  timeout: number,
): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (!bannerShown(doc, options)) return true;
    await settle(100);
  }
  return !bannerShown(doc, options);
}

export interface MinimumOptions extends ScanOptions {
  /** Attente maximale de la fermeture du bandeau après le clic (ms, 3 000 par défaut). */
  closeTimeout?: number;
  /** Attente après l'ouverture du second niveau (ms). */
  settingsDelay?: number;
}

function keptEssentials(scan: ConsentScan): string[] {
  return scan.toggles
    .filter((toggle) => toggle.kind === 'essential')
    .map((toggle) => toggle.label)
    .filter((label, index, all) => label.length > 0 && all.indexOf(label) === index);
}

/** Applique « Minimum » dans un document. N'agit que sur appel explicite (clic de la personne). */
export async function applyMinimum(
  doc: Document,
  options: MinimumOptions = {},
): Promise<MinimumReport> {
  let scan = scanConsent(doc, options);
  const report: MinimumReport = {
    status: 'no-banner',
    changes: [],
    failed: [],
    clicked: null,
    openedSettings: false,
    closed: false,
    written: [],
    kept: keptEssentials(scan),
  };
  if (scan.containers.length === 0 || !bannerVisible(scan)) {
    // Formulaire seul (inscription, commande) : décocher les offres, ne rien valider.
    if (scan.toggles.length > 0) {
      const applied = await applyProtectiveDefaults(scan);
      report.changes.push(...applied.changes);
      report.failed.push(...applied.failed);
      report.status = report.changes.length > 0 ? 'needs-user' : 'no-banner';
    }
    return report;
  }
  if (scan.cookieWall) {
    report.status = 'cookie-wall';
    return report;
  }

  const before = snapshotStorage(doc);
  const first = await applyProtectiveDefaults(scan);
  report.changes.push(...first.changes);
  report.failed.push(...first.failed);
  scan = scanConsent(doc, options);
  let target = pickRefusal(scan);

  if (!target) {
    const settingsButton = firstSafe(scan, SETTINGS);
    if (settingsButton?.element.closest('a[href]') === null) {
      (settingsButton.element as HTMLElement).click();
      report.openedSettings = true;
      await settle(options.settingsDelay ?? 400);
      scan = scanConsent(doc, options);
      const second = await applyProtectiveDefaults(scan);
      report.changes.push(...second.changes);
      report.failed.push(...second.failed);
      scan = scanConsent(doc, options);
      target = pickRefusal(scan);
    }
  }
  report.kept = keptEssentials(scan);
  // « Enregistrer » ne vaut refus que si toutes les cases ont pu être décochées.
  if (!target || (target.kind === 'save-choices' && report.failed.length > 0)) {
    report.status = 'needs-user';
    return report;
  }
  assertSafeConsentButton(target, scan, target.kind === 'reject-all' ? REFUSE : SAVE);
  (target.element as HTMLElement).click();
  report.clicked = target;
  report.closed = await waitUntilClosed(doc, options, options.closeTimeout ?? 3000);
  report.written = diffStorage(before, snapshotStorage(doc));
  report.status = 'done';
  return report;
}
