/**
 * Choix protecteurs dans les formulaires de consentement.
 *
 * Règles de sécurité (vérifiées par les tests) :
 * - seules les cases et interrupteurs de finalité sont modifiés, et seulement vers « décoché » ;
 * - aucun bouton n'est jamais activé : ni « Tout accepter », ni « Tout refuser », ni
 *   « Enregistrer », ni achat, ni envoi de formulaire. L'utilisateur valide lui-même ;
 * - la case « J'accepte les CGU » n'est jamais touchée ;
 * - chaque modification est enregistrée et annulable.
 */
import {
  UI_HOST_ID,
  containsDeep,
  forEachElementDeep,
  isHiddenDeep,
  isOwnUi,
  parentAcrossShadow,
  querySelectorAllDeep,
  type DeepWalkOptions,
  type ShadowOpener,
} from '../shared/dom';
import { TCF_LOCATOR_SELECTOR, cmpForElement, cmpForFrameUrl, type CmpRef } from './cmp';
import {
  CONSENT_VOCABULARY,
  COOKIE_WALL,
  NEWSLETTER_FORM,
  ORDER_FORM,
  classifyButton,
  classifyPurpose,
  isValidationLabel,
  normalizeLabel,
  type ButtonKind,
  type PurposeContext,
  type PurposeKind,
} from './labels';

export interface ConsentContainer {
  element: Element;
  context: 'cmp' | 'banner';
}

export interface ToggleInfo {
  element: Element;
  label: string;
  kind: PurposeKind;
  checked: boolean;
  disabled: boolean;
  context: PurposeContext;
}

export interface ButtonInfo {
  element: Element;
  label: string;
  kind: ButtonKind;
}

/** Asymétries trompeuses entre accepter et refuser (codes traduits par l'interface). */
export type Asymmetry =
  'no-reject' | 'reject-in-settings-only' | 'reject-is-link' | 'reject-smaller';

export interface ConsentScan {
  cmp: CmpRef | null;
  /** Cadre de localisation TCF de l'IAB présent dans la page. */
  tcf: boolean;
  containers: ConsentContainer[];
  toggles: ToggleInfo[];
  buttons: ButtonInfo[];
  cookieWall: boolean;
  asymmetries: Asymmetry[];
}

/** `activation` : comme un clic de l'utilisateur ; `events` : état forcé, à vérifier. */
export type ChangeMethod = 'activation' | 'events';

export interface ConsentChange {
  id: number;
  element: Element;
  label: string;
  kind: PurposeKind;
  from: boolean;
  to: boolean;
  method: ChangeMethod;
  undone: boolean;
}

export interface FailedToggle {
  toggle: ToggleInfo;
  reason: GuardReason | RefusalReason;
}

export interface ApplyReport {
  changes: ConsentChange[];
  /** Cases qui auraient dû être décochées mais que la page refuse de modifier. */
  failed: FailedToggle[];
  /** Bouton à mettre en évidence pour que l'utilisateur valide lui-même. */
  validateButton: ButtonInfo | null;
}

export type GuardReason =
  | 'not-a-toggle'
  | 'own-ui'
  | 'not-html'
  | 'forbidden-element'
  | 'submit-control'
  | 'activating-ancestor'
  | 'disabled'
  | 'terms-acceptance'
  | 'validation-label';

export type RefusalReason = 'detached' | 'refused';

/** Cible interdite : la garde refuse avant toute activation. */
export class UnsafeTargetError extends Error {
  readonly reason: GuardReason;
  constructor(reason: GuardReason) {
    super(`Cible refusée : ${reason}`);
    this.name = 'UnsafeTargetError';
    this.reason = reason;
  }
}

/** Cible autorisée, mais la page n'a pas accepté la modification. */
export class ToggleRefusedError extends Error {
  readonly reason: RefusalReason;
  constructor(reason: RefusalReason) {
    super(`Modification refusée : ${reason}`);
    this.name = 'ToggleRefusedError';
    this.reason = reason;
  }
}

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const TOGGLE_SELECTOR = 'input[type="checkbox"], [role="switch"], [role="checkbox"]';
const BUTTON_SELECTOR =
  'button, [role="button"], input[type="submit"], input[type="button"], input[type="image"], a[href]';
const GENERIC_CONTAINER_HINT =
  /cookie|consent|gdpr|rgpd|\bcmp\b|privacy-?(?:banner|center|settings)|banniere|bandeau/i;
const NEVER_CONTAINER = new Set(['HTML', 'HEAD', 'BODY', 'MAIN']);
const MAX_BANNER_TEXT = 20_000;
/** Éléments qui ne sont jamais activés, même avec un rôle de case. */
const FORBIDDEN_TOGGLE_TAGS = new Set([
  'A',
  'AREA',
  'LABEL',
  'SUMMARY',
  'DETAILS',
  'SELECT',
  'OPTION',
  'FORM',
  'IFRAME',
  'IMG',
  'VIDEO',
  'AUDIO',
  'OBJECT',
  'EMBED',
  'TEXTAREA',
]);
/**
 * Boutons qui enregistrent un choix : un bandeau n'est retenu que s'il en montre au moins un.
 * Un simple bouton « Paramètres des cookies » laissé flottant après le choix n'est pas un bandeau.
 */
const DECISIVE_BUTTON_KINDS: ReadonlySet<ButtonKind> = new Set([
  'accept-all',
  'reject-all',
  'save-choices',
]);

function tagOf(element: Element): string {
  return element.tagName.toUpperCase();
}

function isCheckboxInput(element: Element): element is HTMLInputElement {
  return tagOf(element) === 'INPUT' && (element as HTMLInputElement).type === 'checkbox';
}

export function isChecked(element: Element): boolean {
  if (isCheckboxInput(element)) return element.checked;
  return element.getAttribute('aria-checked') === 'true';
}

function isDisabled(element: Element): boolean {
  if ((element as Partial<HTMLInputElement>).disabled === true) return true;
  return (
    element.getAttribute('aria-disabled') === 'true' ||
    element.getAttribute('aria-readonly') === 'true'
  );
}

function rootOf(element: Element): Document | ShadowRoot {
  const root = element.getRootNode();
  return root.nodeType === 11 ? (root as ShadowRoot) : element.ownerDocument;
}

function textById(element: Element, ids: string): string {
  const root = rootOf(element);
  return ids
    .split(/\s+/)
    .map((id) => (id ? (root.getElementById(id)?.textContent ?? '') : ''))
    .join(' ');
}

function labelForId(element: Element): string {
  if (!element.id) return '';
  for (const label of Array.from(rootOf(element).querySelectorAll('label[for]'))) {
    if (label.getAttribute('for') === element.id) return normalizeLabel(label.textContent);
  }
  return '';
}

/** Libellé d'une case : aria-label, aria-labelledby, <label>, puis texte de la ligne. */
export function labelOf(element: Element): string {
  const aria = element.getAttribute('aria-label');
  if (aria && aria.trim().length > 0) return normalizeLabel(aria);
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = normalizeLabel(textById(element, labelledBy));
    if (text.length > 0) return text;
  }
  const forId = labelForId(element);
  if (forId.length > 0) return forId;
  const wrapping = element.closest('label');
  if (wrapping) {
    const text = normalizeLabel(wrapping.textContent);
    if (text.length > 0) return text;
  }
  let row: Element | null = element.parentElement;
  for (let depth = 0; row && depth < 5; depth++) {
    const text = normalizeLabel(row.textContent);
    if (text.length > 0) return text.length <= 300 ? text : '';
    row = row.parentElement;
  }
  return '';
}

function buttonLabel(element: Element): string {
  const value = tagOf(element) === 'INPUT' ? (element as HTMLInputElement).value : '';
  return normalizeLabel(element.getAttribute('aria-label') ?? (value || element.textContent));
}

function isSubmitControl(element: Element): boolean {
  const tag = tagOf(element);
  if (tag === 'INPUT') {
    const type = (element as HTMLInputElement).type;
    return type === 'submit' || type === 'image';
  }
  if (tag === 'BUTTON') {
    const button = element as HTMLButtonElement;
    return button.type === 'submit' && button.form !== null;
  }
  return false;
}

/**
 * Un clic sur un élément sans comportement d'activation propre (div[role=switch]) remonte et
 * active le premier ancêtre qui en a un : lien, bouton, étiquette, résumé. Ces cas sont refusés.
 */
function hasActivatingAncestor(element: Element): boolean {
  const ownActivation = isCheckboxInput(element);
  for (let current = parentAcrossShadow(element); current; current = parentAcrossShadow(current)) {
    const tag = tagOf(current);
    if (tag === 'A' && current.hasAttribute('href')) return true;
    if (tag === 'AREA' || tag === 'BUTTON' || tag === 'SUMMARY') return true;
    if (tag === 'INPUT') return true;
    if (tag === 'LABEL' && !ownActivation) return true;
  }
  return false;
}

/**
 * Garde unique avant toute activation : seule une case ou un interrupteur de finalité peut
 * être activé. Toute autre cible lève `UnsafeTargetError` (testé sur tous les boutons des
 * maquettes de CMP).
 */
export function assertSafeToggle(element: Element): void {
  const tag = tagOf(element);
  const role = element.getAttribute('role');
  if (isOwnUi(element)) throw new UnsafeTargetError('own-ui');
  if (element.namespaceURI !== HTML_NS) throw new UnsafeTargetError('not-html');
  const isToggle = isCheckboxInput(element) || role === 'switch' || role === 'checkbox';
  if (!isToggle) throw new UnsafeTargetError('not-a-toggle');
  if (FORBIDDEN_TOGGLE_TAGS.has(tag) || element.hasAttribute('href')) {
    throw new UnsafeTargetError('forbidden-element');
  }
  if (tag === 'INPUT' && !isCheckboxInput(element))
    throw new UnsafeTargetError('forbidden-element');
  if (isSubmitControl(element)) throw new UnsafeTargetError('submit-control');
  if (hasActivatingAncestor(element)) throw new UnsafeTargetError('activating-ancestor');
  if (isDisabled(element)) throw new UnsafeTargetError('disabled');
  const label = labelOf(element);
  if (classifyPurpose(label, 'form') === 'terms-acceptance') {
    throw new UnsafeTargetError('terms-acceptance');
  }
  if (isValidationLabel(label)) throw new UnsafeTargetError('validation-label');
}

function walkOptions(shadowOpener: ShadowOpener | undefined): DeepWalkOptions {
  const options: DeepWalkOptions = { prune: (element) => element.id === UI_HOST_ID };
  if (shadowOpener) options.shadowOpener = shadowOpener;
  return options;
}

function hintOf(element: Element): string {
  const className = typeof element.className === 'string' ? element.className : '';
  return `${element.id} ${className} ${element.getAttribute('aria-label') ?? ''}`;
}

function isDialogLike(element: Element): boolean {
  const role = element.getAttribute('role');
  return (
    role === 'dialog' ||
    role === 'alertdialog' ||
    element.getAttribute('aria-modal') === 'true' ||
    tagOf(element) === 'DIALOG'
  );
}

function consentButtonsIn(container: Element, options: DeepWalkOptions): ButtonInfo[] {
  const buttons: ButtonInfo[] = [];
  for (const element of querySelectorAllDeep(container, BUTTON_SELECTOR, options)) {
    // Un interrupteur <button role="switch"> est une case, pas un bouton de validation.
    if (element.matches(TOGGLE_SELECTOR) || isHiddenDeep(element)) continue;
    const label = buttonLabel(element);
    if (label.length === 0 && !isSubmitControl(element)) continue;
    buttons.push({ element, label, kind: classifyButton(label, isSubmitControl(element)) });
  }
  return buttons;
}

/**
 * Repère les bandeaux de consentement (CMP connues et génériques), Shadow DOM compris.
 * Un bandeau n'est retenu que s'il montre au moins un bouton visible qui enregistre un choix
 * (accepter, refuser, enregistrer) : une fois le choix fait, l'hôte vide que la CMP laisse dans
 * la page (Didomi, OneTrust) ou son bouton flottant « Paramètres » ne comptent plus.
 */
export function findConsentContainers(
  doc: Document,
  shadowOpener?: ShadowOpener,
): { containers: ConsentContainer[]; cmp: CmpRef | null } {
  const options = walkOptions(shadowOpener);
  const frameCmp = cmpForFrameUrl(doc.URL);
  if (frameCmp) {
    return { containers: [{ element: doc.body, context: 'cmp' }], cmp: frameCmp };
  }
  let cmp: CmpRef | null = null;
  const found: ConsentContainer[] = [];
  forEachElementDeep(
    doc.documentElement,
    (element) => {
      if (NEVER_CONTAINER.has(tagOf(element))) return;
      const signature = cmpForElement(element);
      if (signature) {
        cmp ??= signature;
        found.push({ element, context: 'cmp' });
        return;
      }
      if (!isDialogLike(element) && !GENERIC_CONTAINER_HINT.test(hintOf(element))) return;
      const text = element.textContent;
      if (text.length > MAX_BANNER_TEXT || !CONSENT_VOCABULARY.test(text)) return;
      found.push({ element, context: 'banner' });
    },
    options,
  );

  const outer = found.filter(
    (candidate) =>
      !found.some((other) => other !== candidate && containsDeep(other.element, candidate.element)),
  );
  const containers: ConsentContainer[] = [];
  for (const container of outer) {
    const inner = found.filter((other) => containsDeep(container.element, other.element));
    const context = inner.some((other) => other.context === 'cmp') ? 'cmp' : container.context;
    const buttons = consentButtonsIn(container.element, options);
    if (!buttons.some((button) => DECISIVE_BUTTON_KINDS.has(button.kind))) continue;
    containers.push({ element: container.element, context });
  }
  return { containers, cmp };
}

/** Un interrupteur décoratif qui double une vraie case à cocher est ignoré (pas de double clic). */
function duplicatesCheckbox(element: Element): boolean {
  if (isCheckboxInput(element)) return false;
  if (element.querySelector('input[type="checkbox"]')) return true;
  const label = element.closest('label');
  if (!label) return false;
  const control = label.control;
  return (
    label.querySelector('input[type="checkbox"]') !== null ||
    (control !== null && isCheckboxInput(control))
  );
}

function toggleInfo(element: Element, context: PurposeContext): ToggleInfo {
  const label = labelOf(element);
  let kind: PurposeKind = label.length === 0 ? 'unknown' : classifyPurpose(label, context);
  // Un interrupteur « Tout accepter » ou « Enregistrer » est un bouton déguisé : jamais touché.
  if (kind !== 'terms-acceptance' && isValidationLabel(label)) kind = 'unknown';
  return {
    element,
    label,
    kind,
    checked: isChecked(element),
    disabled: isDisabled(element),
    context,
  };
}

/**
 * Formulaire d'inscription (création de mot de passe) ou de commande : seuls endroits où les
 * cases « newsletter », « offres » et « partage avec des partenaires » sont décochées. Sur une
 * page de réglages du compte, elles reflètent un choix déjà fait ; dans un formulaire
 * d'abonnement à une lettre d'information, elles sont l'objet même du formulaire.
 */
function isSignupOrOrderForm(form: Element): boolean {
  const submitLabels = Array.from(
    form.querySelectorAll('button, input[type="submit"], input[type="image"]'),
  )
    .map((element) => buttonLabel(element))
    .join(' ');
  const hints = `${submitLabels} ${form.getAttribute('action') ?? ''} ${hintOf(form)}`.replace(
    /[-_/]+/g,
    ' ',
  );
  if (NEWSLETTER_FORM.test(hints)) return false;
  if (form.querySelector('input[type="password"]')) return true;
  return ORDER_FORM.test(hints);
}

export interface ScanOptions {
  shadowOpener?: ShadowOpener;
}

/** Analyse la page sans rien modifier. */
export function scanConsent(doc: Document, scanOptions: ScanOptions = {}): ConsentScan {
  const options = walkOptions(scanOptions.shadowOpener);
  const { containers, cmp } = findConsentContainers(doc, scanOptions.shadowOpener);
  const toggles: ToggleInfo[] = [];
  const seen = new Set<Element>();
  for (const container of containers) {
    for (const element of querySelectorAllDeep(container.element, TOGGLE_SELECTOR, options)) {
      if (seen.has(element) || duplicatesCheckbox(element)) continue;
      seen.add(element);
      toggles.push(toggleInfo(element, container.context));
    }
  }

  // Formulaires ordinaires : case des CGU (affichée, jamais touchée) et, dans les formulaires
  // d'inscription ou de commande, newsletter, offres et partage avec des partenaires.
  const forms = querySelectorAllDeep(doc.documentElement, 'form, [role="form"]', options);
  const toggleForms: Element[] = [];
  for (const form of forms) {
    if (containers.some((c) => containsDeep(c.element, form))) continue;
    const signup = isSignupOrOrderForm(form);
    for (const element of querySelectorAllDeep(form, TOGGLE_SELECTOR, options)) {
      if (seen.has(element) || duplicatesCheckbox(element)) continue;
      const info = toggleInfo(element, 'form');
      if (info.kind === 'terms-acceptance' || (signup && info.kind === 'marketing-optin')) {
        seen.add(element);
        toggles.push(info);
        if (!toggleForms.includes(form)) toggleForms.push(form);
      }
    }
  }

  const buttons: ButtonInfo[] = [];
  for (const scope of [...containers.map((c) => c.element), ...toggleForms]) {
    for (const button of consentButtonsIn(scope, options)) {
      if (!buttons.some((b) => b.element === button.element)) buttons.push(button);
    }
  }

  const containerText = containers.map((c) => c.element.textContent).join(' ');
  const consentButtons = buttons.filter((b) =>
    containers.some((c) => containsDeep(c.element, b.element)),
  );
  const hasReject = consentButtons.some((b) => b.kind === 'reject-all');
  const hasAccept = consentButtons.some((b) => b.kind === 'accept-all');
  const cookieWall =
    COOKIE_WALL.test(containerText) ||
    (hasAccept && !hasReject && consentButtons.some((b) => b.kind === 'purchase'));

  return {
    cmp,
    tcf: doc.querySelector(TCF_LOCATOR_SELECTOR) !== null,
    containers,
    toggles,
    buttons,
    cookieWall,
    asymmetries: findAsymmetries(consentButtons),
  };
}

function fontSize(element: Element): number {
  const view = element.ownerDocument.defaultView;
  if (!view) return 0;
  return Number.parseFloat(view.getComputedStyle(element).fontSize) || 0;
}

/** Asymétries trompeuses : refuser absent, relégué aux paramètres, en lien ou plus petit. */
export function findAsymmetries(buttons: readonly ButtonInfo[]): Asymmetry[] {
  const accept = buttons.find((b) => b.kind === 'accept-all');
  if (!accept) return [];
  const reject = buttons.find((b) => b.kind === 'reject-all');
  if (!reject) {
    return [buttons.some((b) => b.kind === 'settings') ? 'reject-in-settings-only' : 'no-reject'];
  }
  const out: Asymmetry[] = [];
  if (tagOf(reject.element) === 'A' && tagOf(accept.element) !== 'A') out.push('reject-is-link');
  const acceptSize = fontSize(accept.element);
  const rejectSize = fontSize(reject.element);
  if (acceptSize > 0 && rejectSize > 0 && rejectSize < acceptSize * 0.85) {
    out.push('reject-smaller');
  }
  return out;
}

function settle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setNativeChecked(input: HTMLInputElement, value: boolean): void {
  // Passe par le setter du prototype : certains frameworks remplacent celui de l'instance.
  const descriptor = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input) as object,
    'checked',
  );
  if (descriptor?.set) descriptor.set.call(input, value);
  else input.checked = value;
}

function dispatchInputAndChange(element: Element): void {
  const view = element.ownerDocument.defaultView;
  const EventCtor = view ? view.Event : Event;
  element.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
  element.dispatchEvent(new EventCtor('change', { bubbles: true }));
}

/**
 * Met une case dans l'état voulu, après la garde :
 * 1) activation native de la case elle-même, comme un clic de l'utilisateur (émet click,
 *    input et change : seul moyen fiable avec React, qui écoute « click » sur les cases) ;
 * 2) à défaut, pour une vraie case à cocher : propriété + événements input et change.
 * L'état est relu dans le DOM après chaque tentative.
 */
export async function setToggle(element: Element, value: boolean): Promise<ChangeMethod | null> {
  assertSafeToggle(element);
  if (!element.isConnected) throw new ToggleRefusedError('detached');
  if (isChecked(element) === value) return null;
  (element as HTMLElement).click();
  await settle(30);
  if (isChecked(element) === value) return 'activation';
  if (isCheckboxInput(element)) {
    setNativeChecked(element, value);
    dispatchInputAndChange(element);
    await settle(80);
    if (isChecked(element) === value) return 'events';
  }
  throw new ToggleRefusedError('refused');
}

let nextChangeId = 1;

/** Cases que les choix protecteurs décocheraient (aperçu, sans rien modifier). */
export function planProtectiveDefaults(scan: ConsentScan): ToggleInfo[] {
  return scan.toggles.filter(
    (toggle) =>
      (toggle.kind === 'non-essential' || toggle.kind === 'marketing-optin') &&
      toggle.checked &&
      !toggle.disabled,
  );
}

/** Décoche les finalités non essentielles et les inscriptions commerciales, une par une. */
export async function applyProtectiveDefaults(scan: ConsentScan): Promise<ApplyReport> {
  const changes: ConsentChange[] = [];
  const failed: FailedToggle[] = [];
  for (const toggle of planProtectiveDefaults(scan)) {
    try {
      const method = await setToggle(toggle.element, false);
      if (method === null) continue;
      changes.push({
        id: nextChangeId++,
        element: toggle.element,
        label: toggle.label,
        kind: toggle.kind,
        from: true,
        to: false,
        method,
        undone: false,
      });
    } catch (error) {
      if (error instanceof UnsafeTargetError || error instanceof ToggleRefusedError) {
        failed.push({ toggle, reason: error.reason });
      } else {
        throw error;
      }
    }
  }
  return { changes, failed, validateButton: pickValidateButton(scan, changes.length > 0) };
}

/** Bouton que l'utilisateur doit cliquer lui-même pour enregistrer un choix protecteur. */
export function pickValidateButton(scan: ConsentScan, changed: boolean): ButtonInfo | null {
  const inContainers = scan.buttons.filter((b) =>
    scan.containers.some((c) => containsDeep(c.element, b.element)),
  );
  const byKind = (kind: ButtonKind) => inContainers.find((b) => b.kind === kind) ?? null;
  if (changed) return byKind('save-choices') ?? byKind('reject-all');
  return byKind('reject-all') ?? byKind('save-choices');
}

/** Annule une modification : la case retrouve son état d'origine. */
export async function undoChange(change: ConsentChange): Promise<boolean> {
  if (change.undone) return true;
  try {
    await setToggle(change.element, change.from);
  } catch (error) {
    if (error instanceof UnsafeTargetError || error instanceof ToggleRefusedError) return false;
    throw error;
  }
  change.undone = isChecked(change.element) === change.from;
  return change.undone;
}

/** « Tout annuler » : rétablit l'état d'origine, dans l'ordre inverse des modifications. */
export async function undoAll(changes: readonly ConsentChange[]): Promise<boolean> {
  let ok = true;
  for (const change of [...changes].reverse()) {
    if (!(await undoChange(change))) ok = false;
  }
  return ok;
}
