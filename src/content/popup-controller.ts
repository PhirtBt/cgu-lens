/**
 * Déroulé du pop-up dans la page : ouverture quasi instantanée (titre « lecture en cours »,
 * mots-clés en attente), lecture du bandeau et des documents du site (la page si c'est un
 * document juridique, puis au plus 3 documents liés sur le même site, sans cookies), verdict,
 * puis « Minimum », « Annuler », « Masquer le bandeau » et « Détails » sur clic uniquement.
 *
 * L'analyse des textes se fait dans le service worker de l'extension, hors du fil de la page.
 */
import { bannerShown } from '../consent/minimum';
import { readPage } from '../detector/dom';
import { MIN_LEGAL_WORDS } from '../detector/detect';
import { countWords, type RawBlock } from '../analyzer/text';
import { defaultShadowOpener } from '../shared/dom';
import { t } from '../shared/i18n';
import { MAX_DOC_BYTES } from '../shared/limits';
import { loadSettings } from '../shared/settings';
import { planSiteDocuments } from '../ui/overview';
import { LEVEL_KEYS, reasonLabel, verdictSentence, verdictTitle } from '../verdict/present';
import {
  bannerFacts,
  computeVerdict,
  type BannerFacts,
  type DocFacts,
  type Level,
  type Verdict,
} from '../verdict/verdict';
import { fetchLinkedDocument } from './fetch-doc';
import { Popup, type PopupAction, type PopupModel } from './popup';
import type { MinimumView, PageApi } from './types';

export type PopupTrigger = 'icon' | 'auto';

/** Au-delà, le verdict est rendu avec ce qui a été lu. */
const ANALYSIS_TIMEOUT = 12_000;
/** Verdict « normal » sans bandeau, en mode automatique : la petite fenêtre s'efface seule. */
const QUIET_CLOSE_MS = 6_000;

interface Session {
  api: PageApi;
  popup: Popup;
  trigger: PopupTrigger;
  verdict: Verdict | null;
  banner: boolean;
  pdf: boolean;
  action: PopupAction;
  line: PopupModel['line'];
  hidden: boolean;
}

let session: Session | null = null;
const opener = defaultShadowOpener();
/** Mode automatique : la question « premier pop-up pour ce site ? » n'est posée qu'une fois. */
let autoAsked = false;

function send(message: unknown): Promise<unknown> {
  try {
    return chrome.runtime.sendMessage(message).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asDocFacts(value: unknown): DocFacts | null {
  if (!isRecord(value) || !isRecord(value.facts)) return null;
  const facts = value.facts;
  if (typeof facts.url !== 'string' || !Array.isArray(facts.findings)) return null;
  return facts as unknown as DocFacts;
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function model(current: Session): PopupModel {
  const verdict = current.verdict;
  const level = verdict ? verdict.level : 'pending';
  const compact = level === 'normal' && current.action.kind !== 'result' && current.line === null;
  return {
    level,
    title: verdict ? verdictTitle(verdict) : t('verdictPending'),
    levelLabel: verdict ? t('levelLabel', t(LEVEL_KEYS[verdict.level])) : t('verdictPending'),
    keywords: verdict
      ? verdict.keywords.map((reason) => ({ text: reasonLabel(reason), level: reason.level }))
      : [],
    keywordsPending: verdict === null,
    action: current.action,
    line: current.line,
    menu: { hide: current.banner && !current.hidden },
    compact,
  };
}

function render(): void {
  if (session) session.popup.render(model(session));
}

function minimumResult(view: MinimumView | null): PopupAction {
  if (!view || view.status === 'no-banner') {
    return { kind: 'result', text: t('popNoBanner'), undo: false, hide: false };
  }
  switch (view.status) {
    case 'done':
      return view.closed
        ? { kind: 'result', text: t('popDone'), undo: true, hide: false }
        : { kind: 'result', text: t('popStillOpen'), undo: true, hide: true };
    case 'needs-user':
      return { kind: 'result', text: t('popNeedsUser'), undo: false, hide: true };
    case 'cookie-wall':
      return { kind: 'result', text: t('popCookieWall'), undo: false, hide: true };
  }
}

function asMinimumView(value: unknown): MinimumView | null {
  return isRecord(value) && typeof value.status === 'string'
    ? (value as unknown as MinimumView)
    : null;
}

async function runMinimum(current: Session): Promise<void> {
  current.action = { kind: 'working' };
  render();
  let view: MinimumView | null;
  try {
    view = await current.api.minimum();
  } catch {
    view = null;
  }
  if (!view || view.status === 'no-banner') {
    // Bandeau hébergé dans le cadre d'un autre site (Sourcepoint, TrustArc) : le service worker
    // le règle s'il y a accès (mode automatique).
    const reply = await send({ type: 'minimum-frames' });
    const frames = isRecord(reply) && Array.isArray(reply.results) ? reply.results : [];
    view = frames.map(asMinimumView).find((v) => v !== null && v.status !== 'no-banner') ?? view;
  }
  if (session !== current) return;
  current.action = minimumResult(view);
  if (view?.status === 'done' && view.closed && current.hidden) {
    current.hidden = false;
    current.line = null;
  }
  render();
  // Bandeau qui se ferme lentement : le résultat suit dès qu'il a disparu.
  if (view?.status === 'done' && !view.closed) {
    const deadline = Date.now() + 6_000;
    const timer = setInterval(() => {
      if (session !== current || Date.now() > deadline) {
        clearInterval(timer);
        return;
      }
      if (!bannerShown(document, { shadowOpener: opener })) {
        clearInterval(timer);
        current.action = { kind: 'result', text: t('popDone'), undo: true, hide: false };
        render();
      }
    }, 300);
  }
}

async function undoMinimum(current: Session): Promise<void> {
  current.action = { kind: 'result', text: t('popUndone'), undo: false, hide: false };
  render();
  await current.api.undoMinimum();
}

function hide(current: Session): void {
  const report = current.api.hideBanner();
  if (report.hidden > 0) {
    current.hidden = true;
    current.line = { text: t('popHidden'), button: 'show' };
    if (current.action.kind === 'result') current.action = { ...current.action, hide: false };
  } else {
    current.line = { text: t('popHiddenNone'), button: null };
  }
  render();
}

function show(current: Session): void {
  current.api.showBanner();
  current.hidden = false;
  current.line = null;
  if (current.action.kind === 'result' && current.action.text !== t('popDone')) {
    current.action = { ...current.action, hide: true };
  }
  render();
}

async function explain(current: Session): Promise<void> {
  const reply = await send({ type: 'open-panel' });
  if (session !== current) return;
  if (isRecord(reply) && reply.opened === true) {
    closePopup();
    return;
  }
  current.line = { text: t('popDetailsFailed'), button: null };
  render();
}

export function closePopup(): void {
  session?.popup.remove();
  session = null;
}

async function analyzeBlocks(
  blocks: RawBlock[],
  url: string,
  title: string,
): Promise<DocFacts | null> {
  if (blocks.length === 0) return null;
  return asDocFacts(await send({ type: 'analyze', url, title, blocks }));
}

/** Documents du site : la page si c'est un document juridique, puis les documents liés. */
async function readDocuments(api: PageApi, readLinked: boolean): Promise<DocFacts[]> {
  const reading = api.read();
  const tasks: Promise<DocFacts | null>[] = [];
  const pageIsLegal = reading.detection.verdict === 'legal-document';
  if (pageIsLegal) tasks.push(analyzeBlocks(reading.blocks, reading.url, reading.title));
  if (readLinked) {
    const plan = planSiteDocuments(
      reading.detection.links,
      reading.url,
      pageIsLegal ? reading.detection.docType : null,
    );
    for (const link of plan.read) {
      tasks.push(
        fetchLinkedDocument(link.href, MAX_DOC_BYTES).then((fetched) => {
          // Les PDF liés sont lus dans les Détails (lecteur PDF du panneau).
          if (!fetched.ok || fetched.kind !== 'html') return null;
          const parsed = new DOMParser().parseFromString(fetched.html, 'text/html');
          const linked = readPage(parsed, { url: fetched.url, shadowOpener: () => null });
          if (countWords(linked.snapshot.text) < MIN_LEGAL_WORDS) return null;
          return analyzeBlocks(linked.blocks, fetched.url, parsed.title.trim() || link.text);
        }),
      );
    }
  }
  const timeout = new Promise<null>((resolve) => {
    setTimeout(() => {
      resolve(null);
    }, ANALYSIS_TIMEOUT);
  });
  // Un document illisible n'empêche pas les autres : il est simplement laissé de côté.
  const results = await Promise.all(
    tasks.map((task) => Promise.race([task.catch(() => null), timeout])),
  );
  return results.filter((facts): facts is DocFacts => facts !== null);
}

function currentBanner(api: PageApi): BannerFacts | null {
  if (!bannerShown(document, { shadowOpener: opener })) return null;
  const view = api.scanConsent();
  return bannerFacts({
    paragraphs: view.paragraphs,
    buttons: view.buttons,
    toggles: view.toggles.map((toggle) => ({ title: toggle.title })),
    asymmetries: view.asymmetries,
    cookieWall: view.cookieWall,
  });
}

/**
 * Ouvre le pop-up. En mode automatique, il ne s'ouvre qu'une fois par site et par session, et
 * seulement si un bandeau ou un document juridique est présent.
 */
export async function openPopup(api: PageApi, trigger: PopupTrigger): Promise<boolean> {
  if (window.top !== window) return false;
  if (session) {
    if (trigger === 'icon') session.popup.focus();
    return true;
  }
  const settings = await loadSettings(chrome.storage.local);
  const pdf = /^application\/pdf\b/i.test(document.contentType);
  const banner = pdf ? null : currentBanner(api);
  const reading = api.read();
  const legal = reading.detection.verdict === 'legal-document';
  if (trigger === 'auto') {
    if (autoAsked || (!banner && !legal)) return false;
    autoAsked = true;
    const reply = await send({ type: 'popup-once', origin: location.origin });
    if (!isRecord(reply) || reply.first !== true) return false;
  }
  const popup = new Popup(
    document,
    {
      region: t('popRegion'),
      minimum: t('minButton'),
      minimumHint: t('popMinimumHint'),
      working: t('popWorking'),
      details: t('popDetails'),
      explain: t('popMenuExplain'),
      registry: t('popMenuRegistry'),
      hide: t('popHide'),
      show: t('popShow'),
      undo: t('popUndo'),
      close: t('close'),
    },
    {
      onMinimum: () => {
        if (session) void runMinimum(session);
      },
      onUndo: () => {
        if (session) void undoMinimum(session);
      },
      onHide: () => {
        if (session) hide(session);
      },
      onShow: () => {
        if (session) show(session);
      },
      onExplain: () => {
        if (session) void explain(session);
      },
      onRegistry: () => {
        void send({ type: 'open-dashboard' });
      },
      onClose: closePopup,
    },
    { reducedMotion: settings.motion === 'reduced' || reducedMotion() },
  );
  const current: Session = {
    api,
    popup,
    trigger,
    verdict: null,
    banner: banner !== null,
    pdf,
    action: banner ? { kind: 'minimum' } : { kind: 'none' },
    line: pdf ? { text: t('popPdf'), button: null } : null,
    hidden: false,
  };
  session = current;
  render();
  if (trigger === 'icon') popup.focus();
  // Option « Masquer les bandeaux » : masqué dès l'ouverture, sans rien accepter.
  if (banner && trigger === 'auto' && settings.hideBanners) hide(current);

  // Le pop-up est affiché : l'analyse continue sans retenir l'appelant (clic sur l'icône).
  void settle(current, banner, settings.readLinkedDocs);
  return true;
}

/** Lit les documents, calcule le verdict et fixe la fenêtre sur sa teinte finale. */
async function settle(
  current: Session,
  banner: BannerFacts | null,
  readLinked: boolean,
): Promise<void> {
  const docs = current.pdf ? [] : await readDocuments(current.api, readLinked);
  if (session !== current) return;
  const verdict = computeVerdict({ banners: banner ? [banner] : [], docs });
  current.verdict = verdict;
  render();
  // Résumé du verdict pour l'onglet (tests et Détails) : identifiants et niveaux, sans citation.
  void send({
    type: 'popup-verdict',
    url: location.href,
    level: verdict.level,
    title: verdictTitle(verdict),
    sentence: verdictSentence(verdict),
    reasons: verdict.reasons.map((reason) => ({
      id: reason.id,
      level: reason.level,
      evidence: reason.evidence !== null,
    })),
    keywords: verdict.keywords.map((reason) => reasonLabel(reason)),
    banner: banner !== null,
    docs: docs.map((doc) => doc.url),
  });
  if (current.trigger === 'auto' && verdict.level === 'normal' && !banner) {
    setTimeout(() => {
      if (session === current && !current.popup.engaged()) closePopup();
    }, QUIET_CLOSE_MS);
  }
}

/** Niveau du verdict affiché (tests de bout en bout, résumé). */
export function popupLevel(): Level | 'pending' | null {
  if (!session) return null;
  return session.verdict ? session.verdict.level : 'pending';
}
