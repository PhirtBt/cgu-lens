/**
 * Panneau latéral (ou fenêtre de l'icône si le panneau n'existe pas) : après un clic sur
 * l'icône, lit l'onglet et affiche d'emblée une vue d'ensemble du site : bandeau de
 * consentement, document affiché et documents juridiques liés (politique de confidentialité,
 * politique cookies, CGU), avec un niveau de risque global et les points les plus graves de
 * chacun. Le détail de chaque document s'ouvre au clic.
 *
 * Mode à la demande : l'accès à l'onglet vient de l'autorisation temporaire activeTab, accordée
 * par Chrome au clic sur l'icône. L'analyse elle-même est locale. Seule la lecture des documents
 * liés contacte le réseau : le site déjà ouvert, même origine, sans cookies, au plus 3 requêtes,
 * et seulement si le réglage correspondant est actif (il l'est par défaut).
 */
import { RULES_BY_ID } from '../analyzer/rules';
import { countWords, type BuildOptions, type RawBlock } from '../analyzer/text';
import {
  bannerDocument,
  categoriesIn,
  explainCategories,
  type CategorySource,
} from '../consent/categories';
import type {
  ApplyView,
  ChangeView,
  ConsentView,
  DocFetch,
  FrameReading,
  MinimumUndoView,
  MinimumView,
  SelfFetch,
} from '../content/types';
import { readPage } from '../detector/dom';
import { MIN_LEGAL_WORDS, classifyDocument } from '../detector/detect';
import {
  builtinAvailability,
  createBuiltinSummarizer,
  findLanguageModel,
} from '../llm/chrome-builtin';
import { chunkDocument, buildPrompt } from '../llm/prompt';
import {
  REMOTE_CHUNK_CHARS,
  REMOTE_MAX_CHUNKS,
  REMOTE_PRESETS,
  createRemoteSummarizer,
  hostPermissionPattern,
  previewRemoteRequest,
} from '../llm/remote';
import { permissionObservations, sharingObservation } from '../registry/collect';
import { cookieObservations } from '../registry/cookies';
import type { Observation } from '../registry/registry';
import { formatNumber, t, uiLanguage, type MessageKey } from '../shared/i18n';
import { PENDING_KEY, parsePending } from '../shared/messages';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  parseSettings,
  type Settings,
} from '../shared/settings';
import type {
  AnalysisErrorCode,
  AnalysisResult,
  Finding,
  LegalDocType,
  LegalLink,
  Severity,
  SourceDocument,
} from '../shared/types';
import type { AnalysisReply, AnalysisRequest } from './analysis-worker';
import { categoryText, renderCategories } from './cookies-view';
import { append, button, clear, externalLink, h } from './dom';
import { pdfPageUrl, textFragmentUrl } from './links';
import {
  applyAppearance,
  glidePills,
  liquidHeart,
  magnetic,
  menuButton,
  progressButton,
  revealOnce,
  skeleton,
  velocityTilt,
} from './motion';
import { planSiteDocuments, topFindings } from './overview';
import { pictogram } from '../verdict/pictogram';
import { LEVEL_KEYS, reasonLabel, reasonWhy, verdictTitle } from '../verdict/present';
import { bannerFacts, computeVerdict, docFacts, type Verdict } from '../verdict/verdict';
import { MAX_PDF_BYTES, decodeBase64, looksLikePdf, readPdf } from './pdf';

// --- État ---------------------------------------------------------------------------------

interface FrameConsent {
  frameId: number;
  consent: ConsentView;
  applied: ApplyView | null;
  /** Résultat du bouton « Minimum », s'il a été utilisé. */
  minimum: MinimumView | null;
}

interface AiState {
  phase: 'idle' | 'preview' | 'download' | 'working' | 'done' | 'error';
  result?: AnalysisResult;
  error?: AnalysisErrorCode;
  progress?: number;
}

interface PdfState {
  bytes: Uint8Array;
  wrongPassword: boolean;
  pagesWithoutText: number[];
  pageCount: number;
  pagesRead: number;
  truncated: boolean;
}

/** Raison pour laquelle un document n'a pas de résumé. */
type DocProblem = AnalysisErrorCode | 'other-site' | 'fetch-failed' | 'not-document' | 'empty-page';

/** Un document du site : celui de la page, un document lié, ou un PDF choisi sur l'ordinateur. */
interface DocEntry {
  id: number;
  origin: 'page' | 'link' | 'file';
  type: LegalDocType;
  url: string;
  label: string;
  kind: 'html' | 'pdf';
  status: 'pending' | 'working' | 'done' | 'error';
  progress: number | null;
  problem?: DocProblem;
  frameId?: number;
  doc?: SourceDocument;
  result?: AnalysisResult;
  pdf?: PdfState;
  ai: AiState;
}

type View = { kind: 'overview' } | { kind: 'doc'; id: number } | { kind: 'consent' };

interface TabState {
  tabId: number;
  url: string;
  /** `working` : lecture de la page ; `ready` : vue d'ensemble ; `error` : page illisible. */
  phase: 'idle' | 'working' | 'ready' | 'error';
  status: string;
  progress: number | null;
  error?: AnalysisErrorCode;
  docs: DocEntry[];
  /** Documents juridiques liés non lus d'emblée (autre site, type en double…). */
  otherLinks: LegalLink[];
  fallbackBlocks: RawBlock[];
  consent: FrameConsent[];
  /** « Minimum » : jamais lancé seul, seulement au clic sur le bouton. */
  minimum: 'idle' | 'working' | 'done';
  unreachable: string[];
  recorded: number;
  view: View;
}

/** Identifiant réservé à un PDF choisi sur l'ordinateur (hors de tout onglet). */
const LOCAL_FILE = -1;
const states = new Map<number, TabState>();
let currentTabId: number | null = null;
let settings: Settings = DEFAULT_SETTINGS;
let nextDocId = 1;

const params = new URLSearchParams(location.search);
const fixedTabParam = Number(params.get('tabId'));
const fixedTabId = Number.isInteger(fixedTabParam) && fixedTabParam > 0 ? fixedTabParam : null;

function requireElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément manquant : ${id}`);
  return element;
}

const app = requireElement('app');
const status = requireElement('status');

function newState(tabId: number, url = ''): TabState {
  return {
    tabId,
    url,
    phase: 'idle',
    status: '',
    progress: null,
    docs: [],
    otherLinks: [],
    fallbackBlocks: [],
    consent: [],
    minimum: 'idle',
    unreachable: [],
    recorded: 0,
    view: { kind: 'overview' },
  };
}

function newDoc(
  origin: DocEntry['origin'],
  type: LegalDocType,
  url: string,
  label: string,
  kind: DocEntry['kind'] = 'html',
): DocEntry {
  return {
    id: nextDocId++,
    origin,
    type,
    url,
    label,
    kind,
    status: 'pending',
    progress: null,
    ai: { phase: 'idle' },
  };
}

function current(): TabState | null {
  return currentTabId === null ? null : (states.get(currentTabId) ?? null);
}

function refresh(state: TabState): void {
  if (state.tabId === currentTabId) render();
}

function setWorking(state: TabState, message: string, progress: number | null = null): void {
  state.phase = 'working';
  state.status = message;
  state.progress = progress;
  refresh(state);
}

/** Page illisible dans son ensemble (page interne de Chrome, accès refusé…). */
function failPage(state: TabState, error: AnalysisErrorCode): void {
  state.phase = 'error';
  state.error = error;
  void publishSummary(state);
  refresh(state);
}

function failDoc(state: TabState, entry: DocEntry, problem: DocProblem): void {
  entry.status = 'error';
  entry.problem = problem;
  entry.progress = null;
  refresh(state);
}

// --- Accès à l'onglet ---------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFrameReading(value: unknown): FrameReading | null {
  if (!isRecord(value) || typeof value.url !== 'string' || typeof value.contentType !== 'string') {
    return null;
  }
  if (
    !isRecord(value.detection) ||
    !Array.isArray(value.blocks) ||
    !Array.isArray(value.foreignFrames)
  ) {
    return null;
  }
  // Valeur produite par notre propre script de contenu, dans le monde isolé de l'extension.
  return value as unknown as FrameReading;
}

function asConsentView(value: unknown): ConsentView | null {
  return isRecord(value) &&
    Array.isArray(value.toggles) &&
    Array.isArray(value.buttons) &&
    Array.isArray(value.paragraphs)
    ? (value as unknown as ConsentView)
    : null;
}

function asApplyView(value: unknown): ApplyView | null {
  return isRecord(value) && Array.isArray(value.changes) && isRecord(value.consent)
    ? (value as unknown as ApplyView)
    : null;
}

function asMinimumView(value: unknown): MinimumView | null {
  return isRecord(value) &&
    typeof value.status === 'string' &&
    Array.isArray(value.changes) &&
    Array.isArray(value.written) &&
    Array.isArray(value.kept)
    ? (value as unknown as MinimumView)
    : null;
}

function asMinimumUndoView(value: unknown): MinimumUndoView | null {
  return isRecord(value) && Array.isArray(value.restored) && Array.isArray(value.failed)
    ? (value as unknown as MinimumUndoView)
    : null;
}

function asDocFetch(value: unknown): DocFetch | null {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return null;
  if (!value.ok) return typeof value.reason === 'string' ? (value as DocFetch) : null;
  if (value.kind === 'html' && typeof value.html === 'string' && typeof value.url === 'string') {
    return value as DocFetch;
  }
  if (value.kind === 'pdf' && typeof value.base64 === 'string' && typeof value.url === 'string') {
    return value as DocFetch;
  }
  return null;
}

async function readFrames(tabId: number): Promise<{ frameId: number; reading: FrameReading }[]> {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => {
      const api = (globalThis as unknown as { __cguLens?: { read(): unknown } }).__cguLens;
      return api ? api.read() : null;
    },
  });
  return results.flatMap((entry) => {
    const reading = asFrameReading(entry.result);
    return reading ? [{ frameId: entry.frameId, reading }] : [];
  });
}

/**
 * Messages de Chrome quand une page lui est réservée (constat sur Chrome 158 : « Cannot access a
 * chrome:// URL », « The extensions gallery cannot be scripted. »). Ils ne servent que si
 * l'adresse de l'onglet est inconnue : sans accès accordé, Chrome ne la communique pas.
 */
const RESTRICTED_MESSAGE = /cannot access a chrome|cannot be scripted|chrome-extension:\/\//i;

async function injectionError(url: string, error?: unknown): Promise<AnalysisErrorCode> {
  if (/^(chrome|chrome-extension|edge|about|devtools|view-source):/i.test(url))
    return 'restricted-page';
  if (url === '' && error instanceof Error && RESTRICTED_MESSAGE.test(error.message)) {
    return 'restricted-page';
  }
  if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url)) {
    return 'restricted-page';
  }
  if (url.startsWith('file:') && !(await chrome.extension.isAllowedFileSchemeAccess())) {
    return 'file-access-required';
  }
  return 'injection-blocked';
}

function looksLikePdfUrl(url: string): boolean {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.pdf');
  } catch {
    return false;
  }
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

// --- Analyse (worker) ---------------------------------------------------------------------

let worker: Worker | null = null;
let nextRequest = 1;
const pendingRequests = new Map<
  number,
  {
    resolve: (reply: { doc: SourceDocument; result: AnalysisResult }) => void;
    progress: (p: number) => void;
  }
>();

function analysisWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(chrome.runtime.getURL('analysis-worker.js'));
  worker.onmessage = (event: MessageEvent<AnalysisReply>) => {
    const reply = event.data;
    const pending = pendingRequests.get(reply.id);
    if (!pending) return;
    if (reply.type === 'progress') {
      pending.progress(reply.total === 0 ? 1 : reply.done / reply.total);
    } else {
      pendingRequests.delete(reply.id);
      pending.resolve({ doc: reply.doc, result: reply.result });
    }
  };
  return worker;
}

function runAnalysis(
  blocks: RawBlock[],
  options: BuildOptions,
  progress: (p: number) => void,
): Promise<{ doc: SourceDocument; result: AnalysisResult }> {
  const id = nextRequest++;
  return new Promise((resolve) => {
    pendingRequests.set(id, { resolve, progress });
    const request: AnalysisRequest = { id, blocks, options };
    analysisWorker().postMessage(request);
  });
}

async function analyzeEntry(
  state: TabState,
  entry: DocEntry,
  blocks: RawBlock[],
  options: BuildOptions,
): Promise<void> {
  entry.status = 'working';
  entry.progress = 0;
  refresh(state);
  const { doc, result } = await runAnalysis(blocks, options, (p) => {
    entry.progress = p;
    refresh(state);
  });
  entry.doc = doc;
  entry.result = result;
  entry.progress = null;
  if (result.ok) {
    entry.status = 'done';
  } else {
    entry.status = 'error';
    entry.problem = result.error ?? 'unreadable-text';
  }
  refresh(state);
}

// --- Flux principal -----------------------------------------------------------------------

async function analyzeTab(tabId: number): Promise<void> {
  const state = newState(tabId);
  states.set(tabId, state);
  currentTabId = tabId;
  minimumNotices.delete(tabId);
  setWorking(state, t('panelReading'));
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  state.url = tab?.url ?? '';

  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content.js'],
    });
  } catch (error) {
    if (looksLikePdfUrl(state.url)) {
      await analyzePdfFromTab(state, false);
    } else {
      failPage(state, await injectionError(state.url, error));
    }
    return;
  }

  let readings: { frameId: number; reading: FrameReading }[];
  try {
    readings = await readFrames(tabId);
  } catch (error) {
    failPage(state, await injectionError(state.url, error));
    return;
  }
  const top = readings.find((entry) => entry.frameId === 0);
  if (top) state.url = top.reading.url;
  if (top?.reading.contentType === 'application/pdf') {
    await analyzePdfFromTab(state, true);
    return;
  }

  const consentDone = handleConsent(state);
  const reachedOrigins = new Set(readings.map((entry) => safeOrigin(entry.reading.url)));
  state.unreachable = (top?.reading.foreignFrames ?? [])
    .filter((frame) => !reachedOrigins.has(frame.origin))
    .map((frame) => (frame.cmp ? `${frame.origin} (${frame.cmp})` : frame.origin));

  const legal = readings
    .filter((entry) => entry.reading.detection.verdict === 'legal-document')
    .sort((a, b) => b.reading.detection.score - a.reading.detection.score)[0];
  const links = new Map<string, LegalLink>();
  for (const entry of readings) {
    for (const link of entry.reading.detection.links) {
      const previous = links.get(link.href);
      if (!previous || previous.score < link.score) links.set(link.href, link);
    }
  }

  let pageEntry: DocEntry | null = null;
  if (legal) {
    pageEntry = newDoc(
      'page',
      legal.reading.detection.docType,
      legal.reading.url,
      legal.reading.title,
    );
    pageEntry.frameId = legal.frameId;
    state.docs.push(pageEntry);
  } else {
    state.fallbackBlocks = top?.reading.blocks ?? [];
  }
  const allLinks = [...links.values()];
  const plan = settings.readLinkedDocs
    ? planSiteDocuments(allLinks, state.url, pageEntry?.type ?? null)
    : { read: [], other: allLinks };
  for (const link of plan.read) state.docs.push(newDoc('link', link.type, link.href, link.text));
  state.otherLinks = plan.other.slice(0, 12);
  state.phase = 'ready';
  refresh(state);

  if (legal && pageEntry) {
    const blocks = legal.reading.blocks.map((block) => ({ ...block, frameId: legal.frameId }));
    await analyzeEntry(state, pageEntry, blocks, {
      url: legal.reading.url,
      title: legal.reading.title,
      kind: 'html',
    });
  }
  await consentDone;
  for (const entry of state.docs.filter((doc) => doc.origin === 'link')) {
    await readLinkedDoc(state, entry);
  }
  if (state.docs.length === 0 && state.consent.length === 0 && state.otherLinks.length === 0) {
    state.phase = 'error';
    state.error = 'no-legal-document';
  }
  await recordObservations(state);
  await publishSummary(state);
  refresh(state);
}

/** Lit un document lié depuis la page (script de contenu, même origine), puis l'analyse. */
async function readLinkedDoc(state: TabState, entry: DocEntry): Promise<void> {
  entry.status = 'working';
  refresh(state);
  let fetched: DocFetch | null;
  try {
    const [reply] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, frameIds: [0] },
      func: (url: string, max: number) => {
        const api = (
          globalThis as unknown as {
            __cguLens?: { fetchDocument(u: string, m: number): Promise<unknown> };
          }
        ).__cguLens;
        return api ? api.fetchDocument(url, max) : null;
      },
      args: [entry.url, MAX_PDF_BYTES],
    });
    fetched = asDocFetch(reply?.result);
  } catch {
    fetched = null;
  }
  if (!fetched) {
    failDoc(state, entry, 'fetch-failed');
    return;
  }
  if (!fetched.ok) {
    const problem: DocProblem =
      fetched.reason === 'other-site'
        ? 'other-site'
        : fetched.reason === 'not-document'
          ? 'not-document'
          : fetched.reason === 'too-large'
            ? 'too-long'
            : 'fetch-failed';
    failDoc(state, entry, problem);
    return;
  }
  entry.url = fetched.url;
  if (fetched.kind === 'pdf') {
    entry.kind = 'pdf';
    await analyzePdfEntry(state, entry, decodeBase64(fetched.base64));
    return;
  }
  const parsed = new DOMParser().parseFromString(fetched.html, 'text/html');
  const reading = readPage(parsed, { url: fetched.url, shadowOpener: () => null });
  if (countWords(reading.snapshot.text) < MIN_LEGAL_WORDS) {
    failDoc(state, entry, 'empty-page');
    return;
  }
  const title = parsed.title.trim();
  if (title) entry.label = title;
  if (entry.type === 'unknown') entry.type = classifyDocument(title, '', fetched.url);
  await analyzeEntry(state, entry, reading.blocks, {
    url: fetched.url,
    title: title || entry.label,
    kind: 'html',
  });
}

/** Phase rapportée aux tests et aux lecteurs d'écran, pour le document de la page. */
function summaryPhase(state: TabState): { phase: string; error: string | null } {
  if (state.phase === 'error') return { phase: 'error', error: state.error ?? null };
  if (state.phase !== 'ready') return { phase: state.phase, error: null };
  const page = state.docs.find((doc) => doc.origin !== 'link');
  if (page) {
    return page.status === 'done'
      ? { phase: 'result', error: null }
      : { phase: page.status === 'error' ? 'error' : 'working', error: page.problem ?? null };
  }
  if (state.docs.some((doc) => doc.status === 'done')) return { phase: 'site', error: null };
  if (state.docs.length > 0 || state.otherLinks.length > 0) return { phase: 'links', error: null };
  return { phase: 'error', error: 'no-legal-document' };
}

function quotesExact(entry: DocEntry): boolean | null {
  if (!entry.result) return null;
  return entry.result.findings.every(
    (finding) => entry.doc?.text.slice(finding.start, finding.end) === finding.quote,
  );
}

function ruleIdsOf(entry: DocEntry | undefined): string[] {
  return [...new Set(entry?.result?.findings.map((finding) => finding.ruleId) ?? [])];
}

/**
 * Résumé de la dernière analyse d'un onglet, gardé en mémoire de session (effacé à la fermeture
 * du navigateur, jamais envoyé) : il permet de vérifier, dans les tests de bout en bout, ce que
 * le panneau latéral a réellement affiché.
 */
async function publishSummary(state: TabState): Promise<void> {
  const page = state.docs.find((doc) => doc.origin !== 'link');
  const { phase, error } = summaryPhase(state);
  const summary = {
    phase,
    error,
    kind: page?.kind ?? 'html',
    docType: page?.type ?? 'unknown',
    ruleIds: ruleIdsOf(page),
    quotesExact: page ? quotesExact(page) : null,
    links: state.otherLinks.length,
    docs: state.docs.map((doc) => ({
      origin: doc.origin,
      type: doc.type,
      url: doc.url,
      status: doc.status,
      problem: doc.problem ?? null,
      ruleIds: ruleIdsOf(doc),
      quotesExact: quotesExact(doc),
    })),
    risk: verdictOf(state).level,
    verdict: verdictOf(state).reasons.map((reason) => ({
      id: reason.id,
      level: reason.level,
      evidence: reason.evidence !== null,
    })),
    consentChanges: state.consent.reduce(
      (sum, entry) => sum + (entry.applied?.changes.filter((c) => !c.undone).length ?? 0),
      0,
    ),
    minimum: state.consent.flatMap((entry) =>
      entry.minimum
        ? [
            {
              status: entry.minimum.status,
              clicked: entry.minimum.clicked,
              closed: entry.minimum.closed,
              changes: entry.minimum.changes.length,
              written: entry.minimum.written.map((item) => `${item.area}:${item.key}`),
            },
          ]
        : [],
    ),
    unreachable: state.unreachable,
    recorded: state.recorded,
  };
  await chrome.storage.session.set({ [`summary:${state.tabId}`]: summary }).catch(() => undefined);
}

async function analyzeAnyway(state: TabState): Promise<void> {
  const entry = newDoc(
    'page',
    classifyDocument('', state.fallbackBlocks[0]?.text ?? '', state.url),
    state.url,
    '',
  );
  entry.frameId = 0;
  state.docs.unshift(entry);
  state.phase = 'ready';
  delete state.error;
  state.view = { kind: 'doc', id: entry.id };
  await analyzeEntry(
    state,
    entry,
    state.fallbackBlocks.map((block) => ({ ...block, frameId: 0 })),
    { url: state.url, title: '', kind: 'html' },
  );
  await recordObservations(state);
  await publishSummary(state);
  render();
}

// --- PDF ----------------------------------------------------------------------------------

async function fetchPdfDirect(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { credentials: 'include', cache: 'force-cache' });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > MAX_PDF_BYTES ? null : bytes;
  } catch {
    return null;
  }
}

async function analyzePdfFromTab(state: TabState, injected: boolean): Promise<void> {
  const entry = newDoc('page', 'unknown', state.url, fileName(state.url), 'pdf');
  state.docs.push(entry);
  setWorking(state, t('panelReadingPdfFile'));
  let bytes: Uint8Array | null = null;
  if (injected) {
    const [reply] = await chrome.scripting
      .executeScript({
        target: { tabId: state.tabId, frameIds: [0] },
        func: (max: number) => {
          const api = (
            globalThis as unknown as { __cguLens?: { fetchSelf(m: number): Promise<unknown> } }
          ).__cguLens;
          return api ? api.fetchSelf(max) : null;
        },
        args: [MAX_PDF_BYTES],
      })
      .catch(() => []);
    const fetched = reply?.result as SelfFetch | null | undefined;
    if (fetched?.ok) bytes = decodeBase64(fetched.base64);
  }
  bytes ??= await fetchPdfDirect(state.url);
  state.phase = 'ready';
  if (!bytes) {
    failDoc(
      state,
      entry,
      state.url.startsWith('file:') ? 'file-access-required' : 'pdf-unreachable',
    );
  } else {
    await analyzePdfEntry(state, entry, bytes);
  }
  await recordObservations(state);
  await publishSummary(state);
  refresh(state);
}

async function analyzePdfEntry(
  state: TabState,
  entry: DocEntry,
  bytes: Uint8Array,
  password?: string,
): Promise<void> {
  entry.kind = 'pdf';
  if (!looksLikePdf(bytes)) {
    failDoc(state, entry, 'pdf-invalid');
    return;
  }
  entry.status = 'working';
  entry.progress = 0;
  refresh(state);
  const extraction = await readPdf(bytes, {
    ...(password === undefined ? {} : { password }),
    onProgress: (page, total) => {
      entry.progress = page / total;
      refresh(state);
    },
  });
  if (!extraction.ok) {
    entry.pdf = {
      bytes,
      wrongPassword: extraction.wrongPassword === true,
      pagesWithoutText: [],
      pageCount: extraction.pageCount ?? 0,
      pagesRead: 0,
      truncated: false,
    };
    failDoc(state, entry, extraction.error);
    return;
  }
  delete entry.problem;
  entry.pdf = {
    bytes,
    wrongPassword: false,
    pagesWithoutText: extraction.pagesWithoutText,
    pageCount: extraction.pageCount,
    pagesRead: extraction.pagesRead,
    truncated: extraction.truncated,
  };
  const type = classifyDocument(
    extraction.title ?? '',
    extraction.blocks[0]?.text ?? '',
    entry.url,
  );
  if (type !== 'unknown' || entry.type === 'unknown') entry.type = type;
  if (extraction.title) entry.label = extraction.title;
  await analyzeEntry(state, entry, extraction.blocks, {
    url: entry.url,
    title: extraction.title ?? fileName(entry.url),
    kind: 'pdf',
    pageCount: extraction.pageCount,
  });
  const result = entry.result;
  if (result?.ok && extraction.truncated && !result.warnings.includes('too-long')) {
    result.warnings.push('too-long');
  }
}

function fileName(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
  } catch {
    return '';
  }
}

async function analyzeLocalFile(file: File): Promise<void> {
  const state = newState(LOCAL_FILE, file.name);
  states.set(LOCAL_FILE, state);
  currentTabId = LOCAL_FILE;
  const entry = newDoc('file', 'unknown', file.name, file.name, 'pdf');
  state.docs.push(entry);
  state.phase = 'ready';
  state.view = { kind: 'doc', id: entry.id };
  if (file.size > MAX_PDF_BYTES) {
    failDoc(state, entry, 'too-long');
  } else {
    await analyzePdfEntry(state, entry, new Uint8Array(await file.arrayBuffer()));
    if (entry.doc) entry.doc.title ||= file.name;
  }
  await publishSummary(state);
  render();
}

// --- Consentement -------------------------------------------------------------------------

async function scanFrames(state: TabState): Promise<{ frameId: number; view: ConsentView }[]> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, allFrames: true },
      func: () => {
        const api = (globalThis as unknown as { __cguLens?: { scanConsent(): unknown } }).__cguLens;
        return api ? api.scanConsent() : null;
      },
    });
    return results.flatMap((entry) => {
      const view = asConsentView(entry.result);
      return view && (view.toggles.length > 0 || view.buttons.length > 0)
        ? [{ frameId: entry.frameId, view }]
        : [];
    });
  } catch {
    return [];
  }
}

async function handleConsent(state: TabState): Promise<void> {
  const scans = await scanFrames(state);
  state.consent = scans.map((scan) => ({
    frameId: scan.frameId,
    consent: scan.view,
    applied: null,
    minimum: null,
  }));
  if (settings.protectiveConsent) {
    for (const entry of state.consent) await applyInFrame(state, entry);
  }
  refresh(state);
}

async function callConsent(
  state: TabState,
  frameId: number,
  action: 'apply' | 'undo' | 'undoAll',
  changeId = 0,
): Promise<ApplyView | null> {
  try {
    const [entry] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, frameIds: [frameId] },
      func: async (name: string, id: number) => {
        const api = (
          globalThis as unknown as {
            __cguLens?: {
              applyDefaults(): Promise<unknown>;
              undo(id: number): Promise<unknown>;
              undoAll(): Promise<unknown>;
            };
          }
        ).__cguLens;
        if (!api) return null;
        if (name === 'apply') return api.applyDefaults();
        if (name === 'undo') return api.undo(id);
        return api.undoAll();
      },
      args: [action, changeId],
    });
    return asApplyView(entry?.result);
  } catch {
    return null;
  }
}

async function applyInFrame(state: TabState, entry: FrameConsent): Promise<void> {
  const view = await callConsent(state, entry.frameId, 'apply');
  if (view) {
    entry.applied = view;
    entry.consent = view.consent;
  }
}

async function undoInFrame(
  state: TabState,
  entry: FrameConsent,
  changeId: number | null,
): Promise<void> {
  const view = await callConsent(
    state,
    entry.frameId,
    changeId === null ? 'undoAll' : 'undo',
    changeId ?? 0,
  );
  if (view) {
    const previous = entry.applied;
    entry.applied = {
      ...view,
      validateLabel: previous?.validateLabel ?? null,
      failed: previous?.failed ?? [],
    };
    entry.consent = view.consent;
  }
  render();
}

/** Documents « politique cookies » lus : ils complètent ce que le bandeau ne dit pas. */
function cookieSources(state: TabState): CategorySource[] {
  return state.docs.flatMap((doc) =>
    doc.type === 'cookies' && doc.doc && doc.result?.ok
      ? [{ id: `doc:${String(doc.id)}`, doc: doc.doc }]
      : [],
  );
}

function categoryReports(state: TabState, view: ConsentView) {
  return explainCategories(
    [{ id: 'banner', doc: bannerDocument(view.paragraphs, state.url) }, ...cookieSources(state)],
    view.toggles
      .filter((toggle) => toggle.kind !== 'terms-acceptance' && toggle.kind !== 'marketing-optin')
      .map((toggle) => ({ title: toggle.title, checked: toggle.checked })),
  );
}

// --- Minimum ------------------------------------------------------------------------------

/** Message affiché après l'annulation du Minimum, le temps que la page se recharge. */
const minimumNotices = new Map<number, string>();

async function callMinimum(
  state: TabState,
  frameId: number,
  action: 'minimum' | 'undoMinimum',
): Promise<unknown> {
  try {
    const [entry] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, frameIds: [frameId] },
      func: async (name: string) => {
        const api = (
          globalThis as unknown as {
            __cguLens?: { minimum(): Promise<unknown>; undoMinimum(): Promise<unknown> };
          }
        ).__cguLens;
        if (!api) return null;
        return name === 'minimum' ? api.minimum() : api.undoMinimum();
      },
      args: [action],
    });
    return entry?.result ?? null;
  } catch {
    return null;
  }
}

/** « Minimum » : uniquement sur clic de la personne, dans chaque cadre où un bandeau a été lu. */
async function runMinimum(state: TabState): Promise<void> {
  if (state.minimum === 'working') return;
  state.minimum = 'working';
  render();
  for (const entry of state.consent) {
    entry.minimum = asMinimumView(await callMinimum(state, entry.frameId, 'minimum'));
  }
  // Bandeau encore ouvert (validation laissée à la personne) : l'état des cases est relu. Un
  // bandeau fermé garde sa lecture d'avant le clic, qui sert à expliquer les catégories.
  if (state.consent.some((entry) => entry.minimum?.status === 'needs-user')) {
    const scans = await scanFrames(state);
    for (const entry of state.consent) {
      const scan = scans.find((item) => item.frameId === entry.frameId);
      if (scan && entry.minimum?.status === 'needs-user') entry.consent = scan.view;
    }
  }
  state.minimum = 'done';
  await publishSummary(state);
  render();
}

/**
 * Annulation : si le site a enregistré un refus, il est effacé et la page rechargée (le bandeau
 * réapparaît) ; sinon les cases décochées sont recochées.
 */
async function undoMinimum(state: TabState): Promise<void> {
  const failed: string[] = [];
  let reloading = false;
  for (const entry of state.consent) {
    const minimum = entry.minimum;
    if (!minimum) continue;
    if (minimum.status === 'done') {
      const reply = asMinimumUndoView(await callMinimum(state, entry.frameId, 'undoMinimum'));
      if (!reply) failed.push(minimum.written.map((item) => item.key).join(', '));
      else {
        failed.push(...reply.failed);
        reloading ||= reply.reloading;
      }
    } else if (minimum.changes.length > 0) {
      await undoInFrame(state, entry, null);
    }
    entry.minimum = null;
  }
  state.minimum = 'idle';
  const notice =
    failed.length > 0 ? t('minUndoFailed', failed.join(', ')) : reloading ? t('minUndone') : null;
  if (notice) minimumNotices.set(state.tabId, notice);
  await publishSummary(state);
  render();
}

/** Ce que le Minimum a fait, cadre par cadre : le pire cas l'emporte. */
function minimumOutcome(state: TabState): MinimumView['status'] | 'open' | null {
  const results = state.consent.flatMap((entry) => (entry.minimum ? [entry.minimum] : []));
  if (results.length === 0) return null;
  if (results.some((result) => result.status === 'cookie-wall')) return 'cookie-wall';
  if (results.some((result) => result.status === 'needs-user')) return 'needs-user';
  if (results.some((result) => result.status === 'done' && !result.closed)) return 'open';
  if (results.some((result) => result.status === 'done')) return 'done';
  return 'no-banner';
}

const OUTCOME_KEYS: Record<NonNullable<ReturnType<typeof minimumOutcome>>, MessageKey> = {
  done: 'minDone',
  open: 'minDoneOpen',
  'needs-user': 'minNeedsUser',
  'cookie-wall': 'minCookieWall',
  'no-banner': 'minNoBanner',
};

// --- Registre -----------------------------------------------------------------------------

async function recordObservations(state: TabState): Promise<void> {
  if (!settings.recordRegistry || state.tabId === LOCAL_FILE) return;
  const at = new Date().toISOString();
  const observations: Observation[] = [];
  for (const entry of state.docs) {
    if (!entry.result?.ok || !entry.doc) continue;
    const sharing = sharingObservation(
      entry.doc.url,
      ruleIdsOf(entry),
      entry.doc.title || entry.doc.url,
      at,
    );
    if (sharing) observations.push(sharing);
  }
  const page = state.docs.find((doc) => doc.origin === 'page');
  if (page?.kind !== 'pdf') {
    try {
      const [entry] = await chrome.scripting.executeScript({
        target: { tabId: state.tabId, frameIds: [0] },
        func: () => {
          const api = (
            globalThis as unknown as { __cguLens?: { grantedPermissions(): Promise<unknown> } }
          ).__cguLens;
          return api ? api.grantedPermissions() : [];
        },
      });
      const granted = Array.isArray(entry?.result)
        ? entry.result.filter((v) => typeof v === 'string')
        : [];
      observations.push(
        ...permissionObservations(
          safeOrigin(state.url),
          granted.map((name) => ({ name, state: 'granted' as const })),
          at,
        ),
      );
    } catch {
      // Accès à l'onglet retiré entre-temps : rien à relever.
    }
  }
  // Cookies : seulement si la personne a accordé l'autorisation « cookies » (facultative).
  // Sans cette autorisation, chrome.cookies n'existe pas à l'exécution (le type ne le dit pas).
  const cookiesApi = (chrome as { cookies?: typeof chrome.cookies }).cookies;
  if (cookiesApi && /^https?:/.test(state.url)) {
    try {
      const cookies = await cookiesApi.getAll({ url: state.url });
      observations.push(...cookieObservations(cookies, at));
    } catch {
      // Autorisation d'accès au site absente : les cookies ne sont pas lisibles.
    }
  }
  if (observations.length === 0) return;
  try {
    const reply: unknown = await chrome.runtime.sendMessage({ type: 'record', observations });
    state.recorded = isRecord(reply) && typeof reply.recorded === 'number' ? reply.recorded : 0;
  } catch {
    state.recorded = 0;
  }
}

// --- IA facultative -----------------------------------------------------------------------

async function runAi(entry: DocEntry): Promise<void> {
  const doc = entry.doc;
  if (!doc) return;
  entry.ai = { phase: 'working', progress: 0 };
  render();
  const onProgress = (done: number, total: number) => {
    entry.ai.progress = total === 0 ? 1 : done / total;
    render();
  };
  let result: AnalysisResult;
  if (settings.ai.engine === 'chrome-builtin') {
    const api = findLanguageModel(globalThis);
    if (!api) {
      entry.ai = { phase: 'error', error: 'ai-unavailable' };
      render();
      return;
    }
    result = await createBuiltinSummarizer(api).summarize(doc, { onProgress });
  } else if (settings.ai.engine === 'remote' && settings.ai.remote) {
    const config = settings.ai.remote;
    const pattern = hostPermissionPattern(config.endpoint);
    if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] }))) {
      entry.ai = { phase: 'error', error: 'ai-permission-missing' };
      render();
      return;
    }
    result = await createRemoteSummarizer(config, (url, init) => fetch(url, init)).summarize(doc, {
      onProgress,
    });
  } else {
    return;
  }
  entry.ai = result.ok
    ? { phase: 'done', result }
    : { phase: 'error', result, ...(result.error ? { error: result.error } : {}) };
  render();
}

async function startAi(entry: DocEntry): Promise<void> {
  if (settings.ai.engine === 'remote') {
    entry.ai = { phase: 'preview' };
    render();
    return;
  }
  const api = findLanguageModel(globalThis);
  const language = entry.result?.language === 'en' ? 'en' : 'fr';
  const availability = await builtinAvailability(api, language);
  if (availability === 'unavailable') {
    entry.ai = { phase: 'error', error: 'ai-unavailable' };
    render();
    return;
  }
  if (availability === 'downloadable' || availability === 'downloading') {
    entry.ai = { phase: 'download' };
    render();
    return;
  }
  await runAi(entry);
}

// --- Rendu : textes -----------------------------------------------------------------------

const DOC_TYPE_KEYS: Record<LegalDocType, MessageKey> = {
  terms: 'docKind_terms',
  privacy: 'docKind_privacy',
  cookies: 'docKind_cookies',
  'legal-notice': 'docKind_legal_notice',
  sales: 'docKind_sales',
  unknown: 'docKind_unknown',
};

const ERROR_KEYS: Record<AnalysisErrorCode, MessageKey> = {
  'no-legal-document': 'err_no_legal_document',
  'unreadable-text': 'err_unreadable_text',
  'unsupported-language': 'err_unsupported_language',
  'pdf-password': 'err_pdf_password',
  'pdf-protected': 'err_pdf_protected',
  'pdf-no-text-layer': 'err_pdf_no_text_layer',
  'pdf-invalid': 'err_pdf_invalid',
  'pdf-unreachable': 'err_pdf_unreachable',
  'file-access-required': 'err_file_access_required',
  'injection-blocked': 'err_injection_blocked',
  'restricted-page': 'err_restricted_page',
  'too-long': 'err_too_long',
  'ai-unavailable': 'err_ai_unavailable',
  'ai-permission-missing': 'err_ai_permission_missing',
  'ai-failed': 'err_ai_failed',
  'ai-invalid-response': 'err_ai_invalid_response',
};

const PROBLEM_KEYS: Record<Exclude<DocProblem, AnalysisErrorCode>, MessageKey> = {
  'other-site': 'prob_other_site',
  'fetch-failed': 'prob_fetch_failed',
  'not-document': 'prob_not_document',
  'empty-page': 'prob_empty_page',
};

function problemText(problem: DocProblem): string {
  return problem in PROBLEM_KEYS
    ? t(PROBLEM_KEYS[problem as keyof typeof PROBLEM_KEYS])
    : t(ERROR_KEYS[problem as AnalysisErrorCode]);
}

const SEVERITY_KEYS: Record<Severity, MessageKey> = {
  red: 'sevRed',
  orange: 'sevOrange',
  green: 'sevGreen',
};

const ASYMMETRY_KEYS: Record<string, MessageKey> = {
  'no-reject': 'asym_no_reject',
  'reject-in-settings-only': 'asym_reject_in_settings_only',
  'reject-is-link': 'asym_reject_is_link',
  'reject-smaller': 'asym_reject_smaller',
};

function ruleText(finding: Finding): { label: string; explanation: string } {
  const rule = RULES_BY_ID.get(finding.ruleId);
  if (finding.origin === 'rules' && rule && uiLanguage() === 'en') {
    return { label: rule.labelEn, explanation: rule.explanationEn };
  }
  return {
    label: rule && uiLanguage() === 'en' ? rule.labelEn : finding.label,
    explanation: finding.explanation,
  };
}

function docTitle(entry: DocEntry): string {
  // Un titre vide ne compte pas.
  const title = [entry.doc?.title, entry.label].find(
    (value) => value !== undefined && value !== '',
  );
  return title ?? entry.url;
}

function openView(state: TabState, view: View): void {
  state.view = view;
  render();
  app.focus();
}

// --- Rendu : vue d'ensemble ---------------------------------------------------------------

function renderIdle(): HTMLElement {
  const input = h('input', {
    id: 'pdf-file',
    class: 'visually-hidden',
    attrs: { type: 'file', accept: 'application/pdf,.pdf' },
  });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void analyzeLocalFile(file);
  });
  const notice = currentTabId === null ? undefined : minimumNotices.get(currentTabId);
  return h(
    'section',
    { class: 'card' },
    notice ? h('p', { class: 'notice', attrs: { role: 'status' } }, notice) : null,
    h('p', {}, t('panelIdle')),
    h('label', { class: 'file-button', attrs: { for: 'pdf-file' } }, t('panelPickPdf')),
    input,
  );
}

function renderWorking(state: TabState): HTMLElement {
  return h(
    'section',
    { class: 'card hero working', attrs: { 'aria-busy': 'true' } },
    progressButton(state.status, state.progress),
    skeleton(4),
  );
}

function renderError(state: TabState): HTMLElement {
  const code = state.error ?? 'no-legal-document';
  const section = h(
    'section',
    { class: 'card error', attrs: { role: 'alert' } },
    h('p', {}, t(ERROR_KEYS[code])),
  );
  if (code === 'file-access-required') append(section, renderIdle());
  if (code === 'no-legal-document' && state.fallbackBlocks.length > 0) {
    append(
      section,
      button(t('analyzeAnyway'), () => void analyzeAnyway(state)),
    );
  }
  return section;
}

function verdictOf(state: TabState): Verdict {
  const banners = state.consent.map((entry) =>
    bannerFacts({
      paragraphs: entry.consent.paragraphs,
      buttons: entry.consent.buttons,
      toggles: entry.consent.toggles.map((toggle) => ({ title: toggle.title })),
      asymmetries: settings.flagAsymmetries ? entry.consent.asymmetries : [],
      cookieWall: entry.consent.cookieWall,
    }),
  );
  const docs = state.docs.flatMap((entry) =>
    entry.doc && entry.result ? [docFacts(entry.doc, entry.result)] : [],
  );
  return computeVerdict({ banners, docs });
}

function evidenceSource(state: TabState, source: string): string {
  if (source === 'banner') return t('verdictFromBanner');
  const entry = state.docs.find((doc) => doc.url === source || doc.doc?.url === source);
  return t('verdictFromDoc', entry ? docTitle(entry) : safeHost(source) || source);
}

/** Verdict de la page : titre, pictogramme, puis chaque raison avec sa preuve citée. */
function renderVerdict(state: TabState, verdict: Verdict): HTMLElement[] {
  const label = t(LEVEL_KEYS[verdict.level]);
  const title = h(
    'p',
    { class: 'verdict-title' },
    pictogram(document, verdict.level, t('levelLabel', label)),
    h('span', {}, verdictTitle(verdict)),
  );
  const level = h('p', { class: 'verdict-level' }, t('levelLabel', label));
  if (verdict.reasons.length === 0) {
    return [title, level, h('p', { class: 'muted' }, t('whyNormal'))];
  }
  const list = h('ul', { class: 'reasons', attrs: { 'aria-label': t('verdictWhyTitle') } });
  for (const reason of verdict.reasons) {
    const item = h(
      'li',
      { class: `reason level-${reason.level}` },
      h('strong', {}, reasonLabel(reason)),
      ' ',
      h('span', { class: 'reason-level' }, t(LEVEL_KEYS[reason.level])),
      h('p', {}, reasonWhy(reason)),
    );
    if (reason.evidence) {
      append(
        item,
        h('blockquote', { class: 'quote' }, `« ${reason.evidence.quote} »`),
        h('p', { class: 'muted small' }, evidenceSource(state, reason.evidence.source)),
      );
    }
    append(list, item);
  }
  return [title, level, list];
}

function renderHero(state: TabState): HTMLElement {
  const pending = state.docs.filter((doc) => doc.status === 'pending' || doc.status === 'working');
  const documents = state.docs.filter((doc) => doc.result?.ok === true).length;
  const finished = documents > 0 || state.consent.length > 0;
  const verdict = verdictOf(state);
  const section = h(
    'section',
    {
      class: `card hero level-${finished ? verdict.level : 'pending'}`,
      attrs: { 'aria-labelledby': 'hero-title' },
    },
    h('h2', { id: 'hero-title' }, safeHost(state.url) || state.url),
  );
  if (finished) append(section, ...renderVerdict(state, verdict));
  append(section, renderMinimumBox(state));
  if (pending.length > 0) {
    const total = state.docs.length;
    const done = total - pending.length;
    const bar = h('progress', { attrs: { max: String(total), 'aria-label': t('ovWorking') } });
    bar.value = done;
    append(section, h('p', { class: 'muted' }, t('ovReadingDocs', done + 1, total)), bar);
  } else if (!finished) {
    append(
      section,
      h('p', {}, state.otherLinks.length > 0 ? t('ovNoDocumentLinks') : t('ovNoDocument')),
    );
  }
  if (state.docs.some((doc) => doc.origin === 'link' && doc.status !== 'pending')) {
    append(section, h('p', { class: 'muted' }, t('ovLinkedNote', safeHost(state.url))));
  }
  if (finished) append(section, h('p', { class: 'muted small' }, t('verdictScale')));
  return section;
}

/**
 * Bouton principal « Minimum », visible dès qu'un bandeau ou une case commerciale est lu. Il ne
 * fait rien tant que la personne ne clique pas dessus.
 */
function renderMinimumBox(state: TabState): HTMLElement | null {
  if (state.consent.length === 0) return null;
  const box = h('div', { class: 'minimum', attrs: { 'aria-live': 'polite' } });
  const outcome = minimumOutcome(state);
  if (state.minimum === 'working') {
    append(box, progressButton(t('minWorking'), null, 'minimum-button'));
    return box;
  }
  if (state.minimum === 'done' && outcome) {
    append(
      box,
      h('p', { class: outcome === 'done' ? 'minimum-done' : 'warning' }, t(OUTCOME_KEYS[outcome])),
    );
    const actions = h('div', { class: 'actions' });
    if (outcome !== 'cookie-wall' && outcome !== 'no-banner') {
      append(
        actions,
        button(t('minBeforeAfter'), () => {
          openView(state, { kind: 'consent' });
        }),
        button(t('minUndo'), () => void undoMinimum(state), 'secondary'),
      );
    }
    append(box, actions);
    return box;
  }
  if (state.consent.every((entry) => entry.consent.cookieWall)) {
    append(box, h('p', { class: 'warning' }, t('minCookieWall')));
    return box;
  }
  const run = button(t('minButton'), () => void runMinimum(state), 'primary minimum-button');
  append(
    box,
    h('div', { class: 'magnet-zone' }, run),
    h('p', { class: 'minimum-hint' }, t('minHint')),
    h('p', { class: 'muted small' }, t('minSafety')),
  );
  magnetic(run, box);
  return box;
}

function renderConsentCard(state: TabState): HTMLElement | null {
  if (state.consent.length === 0 && state.unreachable.length === 0) return null;
  const section = h(
    'section',
    { class: 'card consent-card', attrs: { 'aria-labelledby': 'consent-card-title' } },
    h('h2', { id: 'consent-card-title' }, t('consentTitle')),
  );
  for (const entry of state.consent) {
    const view = entry.consent;
    const reports = categoryReports(state, view).filter((report) => report.id !== 'essential');
    const partners = reports.find((report) => report.id === 'third-parties')?.partners;
    const parts = [
      view.cmp,
      reports.length > 0 ? t('ovConsentSummary', reports.length) : null,
      partners === undefined ? null : t('catPartners', partners),
    ].filter((part): part is string => part !== null);
    if (parts.length > 0) append(section, h('p', {}, parts.join(' · ')));
    const changed = entry.applied?.changes.filter((change) => !change.undone).length ?? 0;
    if (changed > 0) append(section, h('p', { class: 'muted' }, t('ovConsentChanged', changed)));
    if (view.cookieWall) append(section, h('p', { class: 'warning' }, t('consentCookieWall')));
  }
  if (state.consent.length > 0) {
    append(
      section,
      button(t('ovSeeDetail'), () => {
        openView(state, { kind: 'consent' });
      }),
    );
  }
  for (const origin of state.unreachable)
    append(section, h('p', { class: 'muted' }, t('frameUnreachable', origin)));
  return section;
}

function openInTab(url: string): void {
  void chrome.tabs.create({ url });
}

function renderDocCard(state: TabState, entry: DocEntry): HTMLElement {
  const card = h(
    'article',
    { class: `card doc-card status-${entry.status}` },
    h(
      'h2',
      {},
      t(DOC_TYPE_KEYS[entry.type]),
      ' ',
      h(
        'span',
        { class: 'badge' },
        entry.origin === 'link' ? t('ovLinked') : entry.origin === 'page' ? t('ovThisPage') : '',
      ),
    ),
    h('p', { class: 'muted doc-label' }, docTitle(entry)),
  );
  if (entry.status === 'pending' || entry.status === 'working') {
    card.setAttribute('aria-busy', 'true');
    append(
      card,
      h(
        'p',
        { class: 'visually-hidden' },
        entry.status === 'pending' ? t('ovPending') : t('ovWorking'),
      ),
      skeleton(3),
    );
    return card;
  }
  revealOnce(card, `${String(state.tabId)}:${String(entry.id)}`);
  if (entry.status === 'error' || !entry.result) {
    append(card, h('p', { class: 'warning' }, problemText(entry.problem ?? 'unreadable-text')));
    if (entry.origin === 'link') {
      append(
        card,
        button(t('openLink'), () => {
          openInTab(entry.url);
        }),
      );
    } else if (entry.pdf || entry.problem === 'unsupported-language') {
      append(
        card,
        button(t('ovSeeDetail'), () => {
          openView(state, { kind: 'doc', id: entry.id });
        }),
      );
    }
    return card;
  }
  const stats = entry.result.stats;
  append(
    card,
    h('p', {}, t('statPoints', stats.points.red, stats.points.orange, stats.points.green)),
  );
  const top = topFindings(entry.result.findings, 2);
  if (top.length === 0) {
    append(card, h('p', { class: 'muted' }, t('ovNoSerious')));
  } else {
    const list = h('ul', { class: 'top-points' });
    for (const finding of top) {
      append(
        list,
        h('li', { class: `finding ${finding.severity}` }, h('strong', {}, ruleText(finding).label)),
      );
    }
    append(card, list);
  }
  append(
    card,
    button(t('ovSeeDetail'), () => {
      openView(state, { kind: 'doc', id: entry.id });
    }),
  );
  velocityTilt(card);
  return card;
}

function renderOtherLinks(state: TabState): HTMLElement | null {
  if (state.otherLinks.length === 0) return null;
  const list = h('ul', { class: 'links' });
  for (const link of state.otherLinks) {
    append(
      list,
      h(
        'li',
        {},
        h(
          'span',
          {},
          link.text || link.href,
          ' ',
          h(
            'span',
            { class: 'muted' },
            safeOrigin(link.href) === safeOrigin(state.url)
              ? `(${t(DOC_TYPE_KEYS[link.type])})`
              : `(${t(DOC_TYPE_KEYS[link.type])} · ${t('ovOtherSite')})`,
          ),
        ),
        ' ',
        button(t('openLink'), () => {
          openInTab(link.href);
        }),
      ),
    );
  }
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, t('ovOtherDocs')),
    list,
    h('p', { class: 'muted' }, t('openLinkHint')),
  );
}

function renderOverview(state: TabState): HTMLElement {
  const container = h('div', { class: 'overview' }, renderHero(state));
  append(container, renderConsentCard(state));
  for (const entry of state.docs) append(container, renderDocCard(state, entry));
  append(container, renderOtherLinks(state));
  if (!state.docs.some((doc) => doc.origin !== 'link') && state.fallbackBlocks.length > 0) {
    append(
      container,
      button(t('analyzeAnyway'), () => void analyzeAnyway(state)),
    );
  }
  if (state.recorded > 0) {
    append(container, h('p', { class: 'muted' }, t('registryRecorded', state.recorded)));
  }
  return container;
}

// --- Rendu : détail d'un document ---------------------------------------------------------

function backButton(state: TabState): HTMLElement {
  return button(
    `← ${t('ovBack')}`,
    () => {
      openView(state, { kind: 'overview' });
    },
    'back',
  );
}

function renderStats(entry: DocEntry, doc: SourceDocument, result: AnalysisResult): HTMLElement {
  const stats = result.stats;
  const coverage = Math.round(stats.coverage * 100);
  const partial = result.warnings.includes('too-long') || coverage < 100;
  const more = h(
    'ul',
    { class: 'stats' },
    h('li', {}, t('statCharacters', formatNumber(stats.characters))),
    h('li', {}, t('catalogVersion', result.catalogVersion)),
    h(
      'li',
      {},
      t('statPassages', stats.passages.red + stats.passages.orange + stats.passages.green),
    ),
  );
  if (entry.pdf) {
    append(more, h('li', {}, t('pdfPages', entry.pdf.pagesRead, entry.pdf.pageCount)));
  }
  const section = h(
    'section',
    { class: 'card doc-head', attrs: { 'aria-labelledby': 'doc-title' } },
    h('h2', { id: 'doc-title' }, doc.title || doc.url),
    h('p', { class: 'muted' }, t(DOC_TYPE_KEYS[entry.type]), ' · ', result.language.toUpperCase()),
    h('h3', { id: 'summary-title' }, t('summaryTitle')),
    h(
      'p',
      { class: 'meta-line' },
      t('statReading', formatNumber(stats.readingMinutes)),
      ' · ',
      t('statLength', formatNumber(stats.words)),
      partial ? '' : ` · ${t('statCoverage', coverage)}`,
    ),
    h(
      'p',
      { class: 'points-line' },
      t('statPoints', stats.points.red, stats.points.orange, stats.points.green),
    ),
  );
  if (partial) append(section, h('p', { class: 'warning' }, t('statPartial', coverage)));
  if (entry.pdf && entry.pdf.pagesWithoutText.length > 0) {
    append(
      section,
      h('p', { class: 'warning' }, t('pdfPagesWithoutText', entry.pdf.pagesWithoutText.length)),
    );
  }
  append(section, h('details', { class: 'more' }, h('summary', {}, t('statMore')), more));
  return section;
}

async function highlightInPage(
  state: TabState,
  finding: Finding,
  feedback: HTMLElement,
): Promise<void> {
  feedback.textContent = '';
  try {
    const [entry] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId, frameIds: [finding.frameId ?? 0] },
      func: (quote: string) => {
        const api = (globalThis as unknown as { __cguLens?: { highlight(q: string): boolean } })
          .__cguLens;
        return api ? api.highlight(quote) : false;
      },
      args: [finding.quote],
    });
    if (entry?.result !== true) feedback.textContent = t('quoteNotFound');
  } catch {
    feedback.textContent = t('quoteNotFound');
  }
}

function renderFinding(
  state: TabState,
  entry: DocEntry,
  group: Finding[],
  open: boolean,
): HTMLElement {
  const [finding] = group;
  if (!finding) return h('div');
  const text = ruleText(finding);
  const feedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const actions = h('div', { class: 'row' });
  if (entry.kind === 'html' && entry.origin === 'page') {
    append(
      actions,
      button(t('showInPage'), () => void highlightInPage(state, finding, feedback)),
    );
  }
  if (entry.kind === 'html') {
    const link = textFragmentUrl(entry.doc?.url ?? entry.url, finding.quote);
    const items = [
      {
        label: t('copyQuote'),
        run: () => {
          navigator.clipboard.writeText(finding.quote).then(
            () => {
              feedback.textContent = t('quoteCopied');
            },
            () => {
              feedback.textContent = t('copyFailed');
            },
          );
        },
      },
    ];
    if (link) {
      items.push({
        label: t('passageLink'),
        run: () => {
          openInTab(link);
        },
      });
    }
    append(actions, menuButton(t('menuMore'), items));
  } else if (finding.page !== undefined) {
    const link = entry.origin === 'file' ? null : pdfPageUrl(entry.url, finding.page);
    append(
      actions,
      link
        ? externalLink(link, t('pdfPageLink', finding.page))
        : h('span', { class: 'muted' }, t('pdfPage', finding.page)),
    );
  }
  const item = h(
    'details',
    { class: `finding ${finding.severity}` },
    h(
      'summary',
      {},
      h(
        'h3',
        {},
        finding.severity === 'green' ? liquidHeart() : h('span', { class: 'sev-dot' }),
        text.label,
        finding.origin === 'ai' ? h('span', { class: 'badge ai' }, t('aiGenerated')) : null,
      ),
      h('p', { class: 'finding-line' }, text.explanation),
    ),
    h('blockquote', { attrs: { 'aria-label': t('quoteLabel') } }, finding.quote),
    actions,
    feedback,
  );
  item.open = open;
  if (group.length > 1) {
    const more = h('details', {}, h('summary', {}, t('morePassages', group.length - 1)));
    for (const other of group.slice(1, 6)) append(more, h('blockquote', {}, other.quote));
    append(item, more);
  }
  return item;
}

type SeverityFilter = Severity | 'all';
const filters = new Map<number, SeverityFilter>();

function renderFilter(entry: DocEntry, findings: readonly Finding[]): HTMLElement {
  const active = filters.get(entry.id) ?? 'all';
  const group = h('div', {
    class: 'pills',
    attrs: { role: 'group', 'aria-label': t('filterLabel') },
  });
  const options: [SeverityFilter, string][] = [
    ['all', t('filterAll')],
    ['red', t('sevRed')],
    ['orange', t('sevOrange')],
    ['green', t('sevGreen')],
  ];
  for (const [value, label] of options) {
    const count =
      value === 'all'
        ? new Set(findings.map((f) => f.ruleId)).size
        : new Set(findings.filter((f) => f.severity === value).map((f) => f.ruleId)).size;
    if (value !== 'all' && count === 0) continue;
    const pill = button(
      `${label} (${String(count)})`,
      () => {
        filters.set(entry.id, value);
        render();
      },
      `pill ${value}${value === active ? ' active' : ''}`,
      { 'aria-pressed': value === active ? 'true' : 'false', 'data-filter': value },
    );
    if (value === 'green') pill.prepend(liquidHeart(), ' ');
    append(group, pill);
  }
  glidePills(group, `filter:${String(entry.id)}`);
  return group;
}

function renderFindings(
  state: TabState,
  entry: DocEntry,
  findings: Finding[],
  titleSuffix: string | null,
  filter: SeverityFilter = 'all',
): HTMLElement {
  const container = h('div', { class: 'findings' });
  let first = true;
  for (const severity of ['red', 'orange', 'green'] as const) {
    if (filter !== 'all' && filter !== severity) continue;
    const groups = new Map<string, Finding[]>();
    for (const finding of findings.filter((f) => f.severity === severity)) {
      const group = groups.get(finding.ruleId) ?? [];
      group.push(finding);
      groups.set(finding.ruleId, group);
    }
    if (groups.size === 0) continue;
    const section = h(
      'section',
      { class: `card severity ${severity}` },
      h(
        'h2',
        {},
        t(SEVERITY_KEYS[severity]),
        titleSuffix ? h('span', { class: 'badge ai' }, titleSuffix) : null,
      ),
    );
    for (const group of groups.values()) {
      // Le premier point grave est ouvert : sa citation se lit sans clic.
      append(section, renderFinding(state, entry, group, first && severity === 'red'));
      first = false;
    }
    append(container, section);
  }
  if (findings.length === 0) append(container, h('p', { class: 'card muted' }, t('noFindings')));
  return container;
}

function renderDocProblem(state: TabState, entry: DocEntry): HTMLElement {
  const code = entry.problem ?? 'unreadable-text';
  const section = h(
    'section',
    { class: 'card error', attrs: { role: 'alert' } },
    h('p', {}, problemText(code)),
  );
  if (code === 'pdf-password' && entry.pdf) {
    const field = h('input', {
      id: 'pdf-password',
      attrs: { type: 'password', autocomplete: 'off' },
    });
    const form = h(
      'form',
      { class: 'row' },
      h('label', { attrs: { for: 'pdf-password' } }, t('pdfPassword')),
      field,
      h('button', { attrs: { type: 'submit' } }, t('pdfPasswordSubmit')),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const bytes = entry.pdf?.bytes;
      if (bytes) {
        void analyzePdfEntry(state, entry, bytes, field.value).then(async () => {
          await publishSummary(state);
          render();
        });
      }
    });
    if (entry.pdf.wrongPassword) append(section, h('p', { class: 'muted' }, t('pdfWrongPassword')));
    append(section, form);
  }
  if (code === 'file-access-required' || code === 'pdf-unreachable') {
    append(section, renderIdle());
  }
  if (entry.result && entry.doc && code === 'unsupported-language') {
    append(section, h('p', { class: 'muted' }, t('languageUnsupported')));
  }
  return section;
}

function renderAi(entry: DocEntry): HTMLElement | null {
  if (settings.ai.engine === 'rules' || !entry.doc || !entry.result?.ok) return null;
  const engineLabel =
    settings.ai.engine === 'chrome-builtin'
      ? t('aiEngine_chrome_builtin')
      : t('aiEngine_remote', settings.ai.remote ? new URL(settings.ai.remote.endpoint).host : '');
  const section = h(
    'section',
    { class: 'card', attrs: { 'aria-labelledby': 'ai-title' } },
    h('h2', { id: 'ai-title' }, t('aiTitle')),
    h('p', { class: 'muted' }, engineLabel),
  );
  const ai = entry.ai;
  const doc = entry.doc;
  switch (ai.phase) {
    case 'idle':
      append(
        section,
        button(t('aiRun'), () => void startAi(entry)),
      );
      break;
    case 'download':
      append(
        section,
        h('p', {}, t('aiDownload')),
        button(t('aiDownloadStart'), () => {
          void runAi(entry);
        }),
      );
      break;
    case 'preview': {
      const config = settings.ai.remote;
      if (!config) break;
      const chunks = chunkDocument(doc, REMOTE_CHUNK_CHARS).slice(0, REMOTE_MAX_CHUNKS);
      const first = chunks[0];
      if (!first) break;
      const preview = previewRemoteRequest(config, buildPrompt(first));
      const preset = REMOTE_PRESETS.find((p) => p.endpoint === config.endpoint);
      append(
        section,
        h('h3', {}, t('aiPreviewTitle')),
        h('p', {}, t('aiPreviewHost', preview.host)),
        preset ? h('p', {}, externalLink(preset.policyUrl, t('aiPreviewPolicy'))) : null,
        h('p', {}, t('aiPreviewRequests', chunks.length)),
        h(
          'pre',
          { class: 'preview', attrs: { tabindex: '0' } },
          `POST ${preview.url}\n${JSON.stringify(preview.headers, null, 2)}\n\n${preview.body}`,
        ),
      );
      for (const [index, chunk] of chunks.slice(1).entries()) {
        append(
          section,
          h(
            'details',
            {},
            h('summary', {}, t('aiPreviewChunk', index + 2)),
            h('pre', { class: 'preview' }, buildPrompt(chunk)),
          ),
        );
      }
      append(
        section,
        h(
          'div',
          { class: 'row' },
          button(t('aiSend'), () => void runAi(entry), 'primary'),
          button(t('cancel'), () => {
            entry.ai = { phase: 'idle' };
            render();
          }),
        ),
      );
      break;
    }
    case 'working': {
      append(section, progressButton(t('aiRun'), ai.progress ?? 0));
      break;
    }
    case 'error':
      append(
        section,
        h(
          'p',
          { class: 'error', attrs: { role: 'alert' } },
          t(ERROR_KEYS[ai.error ?? 'ai-failed']),
        ),
      );
      if (ai.error === 'ai-permission-missing' && settings.ai.remote) {
        const pattern = hostPermissionPattern(settings.ai.remote.endpoint);
        if (pattern) {
          append(
            section,
            button(t('aiGrant', new URL(settings.ai.remote.endpoint).host), () => {
              void chrome.permissions.request({ origins: [pattern] }).then((granted) => {
                entry.ai = { phase: granted ? 'preview' : 'error', error: 'ai-permission-missing' };
                render();
              });
            }),
          );
        }
      }
      break;
    case 'done': {
      const result = ai.result;
      if (!result) break;
      const report = result.ai;
      if (report) {
        append(
          section,
          h('p', { class: 'muted' }, t('aiChunks', report.chunksRead, report.chunks)),
        );
        if (report.rejectedQuotes > 0)
          append(section, h('p', { class: 'warning' }, t('aiRejected', report.rejectedQuotes)));
        if (report.invalidResponses > 0)
          append(section, h('p', { class: 'warning' }, t('aiInvalid', report.invalidResponses)));
      }
      append(
        section,
        renderFindings(currentStateOrThrow(), entry, result.findings, t('aiGenerated')),
      );
      break;
    }
  }
  return section;
}

function currentStateOrThrow(): TabState {
  const state = current();
  if (!state) throw new Error('Aucun onglet affiché');
  return state;
}

function renderDocDetail(state: TabState, entry: DocEntry): HTMLElement {
  const container = h('div', { class: 'detail' });
  if (state.tabId !== LOCAL_FILE) append(container, backButton(state));
  const result = entry.result;
  const doc = entry.doc;
  if (entry.status === 'pending' || entry.status === 'working') {
    const bar = h('progress', { attrs: { max: '1', 'aria-label': t('ovWorking') } });
    if (entry.progress !== null) bar.value = entry.progress;
    append(container, h('section', { class: 'card' }, h('p', {}, t('ovWorking')), bar));
    return container;
  }
  if (entry.status === 'error' || !result?.ok || !doc) {
    append(container, renderDocProblem(state, entry));
    return container;
  }
  append(
    container,
    renderStats(entry, doc, result),
    result.findings.length > 0 ? renderFilter(entry, result.findings) : null,
    renderFindings(state, entry, result.findings, null, filters.get(entry.id) ?? 'all'),
    renderAi(entry),
  );
  return container;
}

// --- Rendu : détail du bandeau ------------------------------------------------------------

function renderConsent(state: TabState): HTMLElement | null {
  if (state.consent.length === 0 && state.unreachable.length === 0) return null;
  const section = h(
    'section',
    { class: 'card', attrs: { 'aria-labelledby': 'consent-title' } },
    h('h2', { id: 'consent-title' }, t('consentTitle')),
  );
  const sourceLabel = (source: string): string => {
    if (source === 'banner') return t('catSourceBanner');
    const doc = state.docs.find((entry) => `doc:${String(entry.id)}` === source);
    return doc ? docTitle(doc) : source;
  };
  for (const entry of state.consent) {
    const view = entry.consent;
    if (view.cmp) append(section, h('p', { class: 'muted' }, t('consentCmp', view.cmp)));
    if (view.cookieWall) append(section, h('p', { class: 'warning' }, t('consentCookieWall')));
    if (entry.minimum && entry.minimum.status !== 'no-banner') {
      append(section, renderMinimumDetail(state, entry, entry.minimum));
    }
    append(section, renderCategories(categoryReports(state, view), sourceLabel));
    // Après un refus enregistré par le site, le bandeau est fermé : l'annulation passe par
    // « Annuler le Minimum » plutôt que case par case.
    if (entry.minimum?.status !== 'done') {
      append(section, h('h3', {}, t('consentDoneTitle')));
      if (view.toggles.some((toggle) => toggle.kind === 'terms-acceptance')) {
        append(section, h('p', { class: 'muted' }, t('consentTerms')));
      }
      const applied = entry.applied;
      if (!applied) {
        const candidates = view.toggles.filter(
          (toggle) =>
            (toggle.kind === 'non-essential' || toggle.kind === 'marketing-optin') &&
            toggle.checked &&
            !toggle.disabled,
        );
        if (candidates.length > 0) {
          append(
            section,
            button(
              t('consentApply'),
              () => void applyInFrame(state, entry).then(render),
              'primary',
            ),
          );
        } else {
          append(section, h('p', {}, t('consentNone')));
        }
      } else {
        if (applied.changes.length === 0) {
          append(section, h('p', {}, t('consentNone')));
        } else {
          const list = h('ul', { class: 'changes' });
          for (const change of applied.changes) {
            append(
              list,
              h(
                'li',
                {},
                h('span', {}, change.title || change.label),
                ' ',
                change.undone
                  ? h('span', { class: 'muted' }, t('consentUndone'))
                  : button(t('consentUndo'), () => void undoInFrame(state, entry, change.id)),
              ),
            );
          }
          append(section, h('p', {}, t('consentChanged')), list);
          if (applied.changes.some((change) => !change.undone)) {
            append(
              section,
              button(t('consentUndoAll'), () => void undoInFrame(state, entry, null)),
            );
          }
        }
        if (applied.failed.length > 0) {
          const list = h('ul');
          for (const failed of applied.failed) append(list, h('li', {}, failed.label));
          append(section, h('p', {}, t('consentFailed')), list);
        }
        append(
          section,
          h(
            'p',
            { class: 'notice' },
            applied.validateLabel
              ? t('consentValidate', applied.validateLabel)
              : t('consentValidateNone'),
          ),
        );
      }
    }
    if (settings.flagAsymmetries && view.asymmetries.length > 0) {
      const list = h('ul');
      for (const asymmetry of view.asymmetries) {
        const key = ASYMMETRY_KEYS[asymmetry];
        if (key) append(list, h('li', {}, t(key)));
      }
      append(section, h('h3', {}, t('asymTitle')), list);
    }
  }
  for (const origin of state.unreachable)
    append(section, h('p', { class: 'muted' }, t('frameUnreachable', origin)));
  return section;
}

/** Pourquoi une case a été décochée : l'usage de sa catégorie, en une phrase. */
function minimumReason(change: ChangeView): string {
  if (change.kind === 'marketing-optin') return t('minWhyOptin');
  const [category] = categoriesIn(change.title || change.label);
  return category ? categoryText(category, 'use') : t('minWhyOther');
}

/** Tableau « Avant / après » du Minimum, avec l'annulation. */
function renderMinimumDetail(state: TabState, entry: FrameConsent, minimum: MinimumView) {
  const section = h('section', { class: 'minimum-detail' }, h('h3', {}, t('minBeforeAfter')));
  const rows: [string, string, string, string][] = [];
  const unticked = [
    ...(entry.applied?.changes.filter((change) => !change.undone) ?? []),
    ...minimum.changes,
  ];
  for (const change of unticked) {
    rows.push([
      change.title || change.label,
      change.from ? t('minOn') : t('minOff'),
      change.to ? t('minOn') : t('minOff'),
      minimumReason(change),
    ]);
  }
  const after =
    minimum.clicked === null
      ? t('minChoiceNone')
      : minimum.clickedKind === 'save-choices'
        ? t('minChoiceSaved', minimum.clicked)
        : t('minChoiceRefused', minimum.clicked);
  rows.push([
    t('minRowChoice'),
    t('minChoiceNone'),
    after,
    minimum.clicked === null ? t(OUTCOME_KEYS[minimum.status]) : t('minWhyChoice'),
  ]);
  const kept = minimum.kept.length > 0 ? ` (${minimum.kept.join(', ')})` : '';
  rows.push([t('cat_essential'), t('minActive'), t('minActive'), `${t('minWhyEssential')}${kept}`]);
  const table = h(
    'table',
    { class: 'before-after' },
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { attrs: { scope: 'col' } }, t('minColItem')),
        h('th', { attrs: { scope: 'col' } }, t('minColBefore')),
        h('th', { attrs: { scope: 'col' } }, t('minColAfter')),
      ),
    ),
  );
  const body = h('tbody');
  for (const [item, before, afterValue, why] of rows) {
    append(
      body,
      h(
        'tr',
        { class: before === afterValue ? 'same' : 'changed' },
        h(
          'th',
          { attrs: { scope: 'row' } },
          item,
          h('span', { class: 'why' }, t('minWhyLine', why)),
        ),
        h('td', {}, before),
        h('td', {}, afterValue),
      ),
    );
  }
  append(table, body);
  append(section, table);
  if (minimum.openedSettings) append(section, h('p', { class: 'muted' }, t('minOpenedSettings')));
  if (minimum.written.length > 0) {
    append(
      section,
      h(
        'p',
        { class: 'muted' },
        t('minWritten', minimum.written.map((item) => item.key).join(', ')),
      ),
    );
  }
  if (minimum.failed.length > 0) {
    const list = h('ul');
    for (const failed of minimum.failed) append(list, h('li', {}, failed.label));
    append(section, h('p', {}, t('consentFailed')), list);
  }
  if (minimum.status === 'done' || minimum.changes.length > 0) {
    append(
      section,
      button(t('minUndo'), () => void undoMinimum(state), 'secondary'),
      h('p', { class: 'muted' }, t('minUndoHint')),
    );
  }
  return section;
}

function renderConsentDetail(state: TabState): HTMLElement {
  return h('div', { class: 'detail' }, backButton(state), renderConsent(state));
}

// --- Rendu principal ----------------------------------------------------------------------

function render(): void {
  const state = current();
  clear(app);
  if (!state || state.phase === 'idle') {
    append(app, renderIdle());
    status.textContent = '';
    app.dataset.phase = 'idle';
    return;
  }
  status.textContent = state.phase === 'working' ? state.status : '';
  if (state.phase === 'working') {
    append(app, renderWorking(state));
  } else if (state.phase === 'error') {
    append(app, renderError(state));
  } else {
    const view = state.view;
    const entry = view.kind === 'doc' ? state.docs.find((doc) => doc.id === view.id) : undefined;
    if (entry) append(app, renderDocDetail(state, entry));
    else if (view.kind === 'consent') append(app, renderConsentDetail(state));
    else append(app, renderOverview(state));
  }
  // Lecture par les tests de bout en bout et par les lecteurs d'écran : état courant résumé.
  app.dataset.phase = state.phase;
  app.dataset.view = state.view.kind;
  app.dataset.error = state.error ?? '';
}

// --- Démarrage ----------------------------------------------------------------------------

async function handlePending(value: unknown): Promise<void> {
  const pending = parsePending(value);
  if (!pending || Date.now() - pending.at > 60_000) return;
  if (fixedTabId !== null && pending.tabId !== fixedTabId) return;
  await chrome.storage.session.remove(PENDING_KEY);
  await analyzeTab(pending.tabId);
}

async function start(): Promise<void> {
  document.documentElement.lang = uiLanguage();
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = node.dataset.i18n as MessageKey;
    node.textContent = t(key);
  }
  settings = await loadSettings(chrome.storage.local);
  applyAppearance(document.documentElement, settings);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_KEY in changes) {
      settings = parseSettings(changes[SETTINGS_KEY].newValue);
      applyAppearance(document.documentElement, settings);
      render();
    }
    if (area === 'session' && PENDING_KEY in changes)
      void handlePending(changes[PENDING_KEY].newValue);
  });
  if (fixedTabId === null) {
    chrome.tabs.onActivated.addListener(({ tabId }) => {
      currentTabId = tabId;
      render();
    });
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTabId = tab?.id ?? null;
  } else {
    currentTabId = fixedTabId;
  }
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    // Navigation dans l'onglet : l'analyse affichée ne correspond plus à la page.
    if (info.status === 'loading' && states.get(tabId)?.phase !== 'working') {
      states.delete(tabId);
      if (tabId === currentTabId) render();
    }
  });
  render();
  // Fenêtre de l'icône (navigateur sans panneau latéral) ou panneau ouvert pour un onglet donné :
  // l'analyse démarre tout de suite, avec l'accès accordé par le clic sur l'icône.
  if (params.get('popup') === '1' && currentTabId !== null) {
    await analyzeTab(currentTabId);
    return;
  }
  if (params.get('analyze') === '1' && fixedTabId !== null) {
    await analyzeTab(fixedTabId);
    return;
  }
  const stored = await chrome.storage.session.get(PENDING_KEY);
  await handlePending(stored[PENDING_KEY]);
}

void start();
