/**
 * Panneau latéral (ou fenêtre de l'icône si le panneau n'existe pas) : lance la lecture de
 * l'onglet après un clic sur l'icône, affiche le résumé, les choix de consentement et le bilan
 * « Ce que vous acceptez sans le lire ».
 *
 * Mode à la demande : l'accès à l'onglet vient de l'autorisation temporaire activeTab, accordée
 * par Chrome au clic sur l'icône. Aucune requête réseau n'est faite pour analyser une page HTML.
 */
import { RULES_BY_ID } from '../analyzer/rules';
import { bannerDocument, explainCategories } from '../consent/categories';
import type { BuildOptions, RawBlock } from '../analyzer/text';
import type { ApplyView, ConsentView, FrameReading, SelfFetch } from '../content/types';
import { classifyDocument } from '../detector/detect';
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
import { renderCategories } from './cookies-view';
import { append, button, clear, externalLink, h } from './dom';
import { pdfPageUrl, textFragmentUrl } from './links';
import { MAX_PDF_BYTES, decodeBase64, looksLikePdf, readPdf } from './pdf';

// --- État ---------------------------------------------------------------------------------

interface FrameConsent {
  frameId: number;
  consent: ConsentView;
  applied: ApplyView | null;
}

interface AiState {
  phase: 'idle' | 'preview' | 'download' | 'working' | 'done' | 'error';
  result?: AnalysisResult;
  error?: AnalysisErrorCode;
  progress?: number;
}

interface TabState {
  tabId: number;
  url: string;
  phase: 'idle' | 'working' | 'result' | 'error' | 'links';
  status: string;
  progress: number | null;
  kind: 'html' | 'pdf';
  error?: AnalysisErrorCode;
  docType: LegalDocType;
  doc?: SourceDocument;
  result?: AnalysisResult;
  links: LegalLink[];
  fallbackBlocks: RawBlock[];
  consent: FrameConsent[];
  unreachable: string[];
  pdf?: {
    bytes: Uint8Array;
    wrongPassword: boolean;
    pagesWithoutText: number[];
    pageCount: number;
    pagesRead: number;
    truncated: boolean;
  };
  recorded: number;
  ai: AiState;
}

/** Identifiant réservé à un PDF choisi sur l'ordinateur (hors de tout onglet). */
const LOCAL_FILE = -1;
const states = new Map<number, TabState>();
let currentTabId: number | null = null;
let settings: Settings = DEFAULT_SETTINGS;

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
    kind: 'html',
    docType: 'unknown',
    links: [],
    fallbackBlocks: [],
    consent: [],
    unreachable: [],
    recorded: 0,
    ai: { phase: 'idle' },
  };
}

function current(): TabState | null {
  return currentTabId === null ? null : (states.get(currentTabId) ?? null);
}

function setWorking(state: TabState, message: string, progress: number | null = null): void {
  state.phase = 'working';
  state.status = message;
  state.progress = progress;
  if (state.tabId === currentTabId) render();
}

function fail(state: TabState, error: AnalysisErrorCode): void {
  state.phase = 'error';
  state.error = error;
  void publishSummary(state);
  if (state.tabId === currentTabId) render();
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
  return isRecord(value) && Array.isArray(value.toggles) && Array.isArray(value.buttons)
    ? (value as unknown as ConsentView)
    : null;
}

function asApplyView(value: unknown): ApplyView | null {
  return isRecord(value) && Array.isArray(value.changes) && isRecord(value.consent)
    ? (value as unknown as ApplyView)
    : null;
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

async function analyzeBlocks(
  state: TabState,
  blocks: RawBlock[],
  options: BuildOptions,
): Promise<void> {
  setWorking(state, t('panelAnalyzing', 0), 0);
  const { doc, result } = await runAnalysis(blocks, options, (p) => {
    setWorking(state, t('panelAnalyzing', Math.round(p * 100)), p);
  });
  state.doc = doc;
  state.result = result;
  if (result.ok) {
    state.phase = 'result';
  } else {
    state.phase = 'error';
    if (result.error) state.error = result.error;
  }
}

// --- Flux principal -----------------------------------------------------------------------

async function analyzeTab(tabId: number): Promise<void> {
  const state = newState(tabId);
  states.set(tabId, state);
  currentTabId = tabId;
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
      fail(state, await injectionError(state.url, error));
    }
    return;
  }

  let readings: { frameId: number; reading: FrameReading }[];
  try {
    readings = await readFrames(tabId);
  } catch (error) {
    fail(state, await injectionError(state.url, error));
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
  if (legal) {
    state.docType = legal.reading.detection.docType;
    const blocks = legal.reading.blocks.map((block) => ({ ...block, frameId: legal.frameId }));
    await analyzeBlocks(state, blocks, {
      url: legal.reading.url,
      title: legal.reading.title,
      kind: 'html',
    });
  } else {
    const links = new Map<string, LegalLink>();
    for (const entry of readings) {
      for (const link of entry.reading.detection.links) {
        if (!links.has(link.href)) links.set(link.href, link);
      }
    }
    state.links = [...links.values()].slice(0, 12);
    state.fallbackBlocks = top?.reading.blocks ?? [];
    if (state.links.length > 0) {
      state.phase = 'links';
    } else {
      state.phase = 'error';
      state.error = 'no-legal-document';
    }
  }
  await consentDone;
  await recordObservations(state);
  await publishSummary(state);
  if (state.tabId === currentTabId) render();
}

/**
 * Résumé de la dernière analyse d'un onglet, gardé en mémoire de session (effacé à la fermeture
 * du navigateur, jamais envoyé) : il permet de vérifier, dans les tests de bout en bout, ce que
 * le panneau latéral a réellement affiché.
 */
async function publishSummary(state: TabState): Promise<void> {
  const summary = {
    phase: state.phase,
    error: state.error ?? null,
    kind: state.kind,
    docType: state.docType,
    ruleIds: [...new Set(state.result?.findings.map((finding) => finding.ruleId) ?? [])],
    quotesExact: state.result
      ? state.result.findings.every(
          (finding) => state.doc?.text.slice(finding.start, finding.end) === finding.quote,
        )
      : null,
    links: state.links.length,
    consentChanges: state.consent.reduce(
      (sum, entry) => sum + (entry.applied?.changes.filter((c) => !c.undone).length ?? 0),
      0,
    ),
    unreachable: state.unreachable,
    recorded: state.recorded,
  };
  await chrome.storage.session.set({ [`summary:${state.tabId}`]: summary }).catch(() => undefined);
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

async function analyzeAnyway(state: TabState): Promise<void> {
  state.docType = classifyDocument('', state.fallbackBlocks[0]?.text ?? '', state.url);
  await analyzeBlocks(
    state,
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
  state.kind = 'pdf';
  setWorking(state, t('panelReadingPdfFile'));
  let bytes: Uint8Array | null = null;
  if (injected) {
    const [entry] = await chrome.scripting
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
    const fetched = entry?.result as SelfFetch | null | undefined;
    if (fetched?.ok) bytes = decodeBase64(fetched.base64);
  }
  bytes ??= await fetchPdfDirect(state.url);
  if (!bytes) {
    fail(state, state.url.startsWith('file:') ? 'file-access-required' : 'pdf-unreachable');
    return;
  }
  await analyzePdfBytes(state, bytes);
}

async function analyzePdfBytes(
  state: TabState,
  bytes: Uint8Array,
  password?: string,
): Promise<void> {
  state.kind = 'pdf';
  if (!looksLikePdf(bytes)) {
    fail(state, 'pdf-invalid');
    return;
  }
  setWorking(state, t('panelReadingPdfFile'));
  const extraction = await readPdf(bytes, {
    ...(password === undefined ? {} : { password }),
    onProgress: (page, total) => {
      setWorking(state, t('panelReadingPdf', page, total), page / total);
    },
  });
  if (!extraction.ok) {
    state.pdf = {
      bytes,
      wrongPassword: extraction.wrongPassword === true,
      pagesWithoutText: [],
      pageCount: extraction.pageCount ?? 0,
      pagesRead: 0,
      truncated: false,
    };
    fail(state, extraction.error);
    return;
  }
  state.pdf = {
    bytes,
    wrongPassword: false,
    pagesWithoutText: extraction.pagesWithoutText,
    pageCount: extraction.pageCount,
    pagesRead: extraction.pagesRead,
    truncated: extraction.truncated,
  };
  state.docType = classifyDocument(
    extraction.title ?? '',
    extraction.blocks[0]?.text ?? '',
    state.url,
  );
  await analyzeBlocks(state, extraction.blocks, {
    url: state.url,
    title: extraction.title ?? fileName(state.url),
    kind: 'pdf',
    pageCount: extraction.pageCount,
  });
  if (state.result?.ok && extraction.truncated && !state.result.warnings.includes('too-long')) {
    state.result.warnings.push('too-long');
  }
  await recordObservations(state);
  await publishSummary(state);
  if (state.tabId === currentTabId) render();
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
  if (file.size > MAX_PDF_BYTES) {
    fail(state, 'too-long');
    return;
  }
  await analyzePdfBytes(state, new Uint8Array(await file.arrayBuffer()));
  if (state.doc) state.doc.title ||= file.name;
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
  }));
  if (settings.protectiveConsent) {
    for (const entry of state.consent) await applyInFrame(state, entry);
  }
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

// --- Registre -----------------------------------------------------------------------------

async function recordObservations(state: TabState): Promise<void> {
  if (!settings.recordRegistry || state.tabId === LOCAL_FILE) return;
  const at = new Date().toISOString();
  const observations: Observation[] = [];
  if (state.result?.ok && state.doc) {
    const ruleIds = [...new Set(state.result.findings.map((finding) => finding.ruleId))];
    const sharing = sharingObservation(
      state.doc.url,
      ruleIds,
      state.doc.title || state.doc.url,
      at,
    );
    if (sharing) observations.push(sharing);
  }
  if (state.kind === 'html') {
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

async function runAi(state: TabState): Promise<void> {
  const doc = state.doc;
  if (!doc) return;
  state.ai = { phase: 'working', progress: 0 };
  render();
  const onProgress = (done: number, total: number) => {
    state.ai.progress = total === 0 ? 1 : done / total;
    render();
  };
  let result: AnalysisResult;
  if (settings.ai.engine === 'chrome-builtin') {
    const api = findLanguageModel(globalThis);
    if (!api) {
      state.ai = { phase: 'error', error: 'ai-unavailable' };
      render();
      return;
    }
    result = await createBuiltinSummarizer(api).summarize(doc, { onProgress });
  } else if (settings.ai.engine === 'remote' && settings.ai.remote) {
    const config = settings.ai.remote;
    const pattern = hostPermissionPattern(config.endpoint);
    if (!pattern || !(await chrome.permissions.contains({ origins: [pattern] }))) {
      state.ai = { phase: 'error', error: 'ai-permission-missing' };
      render();
      return;
    }
    result = await createRemoteSummarizer(config, (url, init) => fetch(url, init)).summarize(doc, {
      onProgress,
    });
  } else {
    return;
  }
  state.ai = result.ok
    ? { phase: 'done', result }
    : { phase: 'error', result, ...(result.error ? { error: result.error } : {}) };
  render();
}

async function startAi(state: TabState): Promise<void> {
  if (settings.ai.engine === 'remote') {
    state.ai = { phase: 'preview' };
    render();
    return;
  }
  const api = findLanguageModel(globalThis);
  const language = state.result?.language === 'en' ? 'en' : 'fr';
  const availability = await builtinAvailability(api, language);
  if (availability === 'unavailable') {
    state.ai = { phase: 'error', error: 'ai-unavailable' };
    render();
    return;
  }
  if (availability === 'downloadable' || availability === 'downloading') {
    state.ai = { phase: 'download' };
    render();
    return;
  }
  await runAi(state);
}

// --- Rendu --------------------------------------------------------------------------------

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
  return h(
    'section',
    { class: 'card' },
    h('p', {}, t('panelIdle')),
    h('label', { class: 'file-button', attrs: { for: 'pdf-file' } }, t('panelPickPdf')),
    input,
  );
}

function renderWorking(state: TabState): HTMLElement {
  const bar = h('progress', { attrs: { max: '1', 'aria-label': state.status } });
  if (state.progress !== null) bar.value = state.progress;
  return h(
    'section',
    { class: 'card', attrs: { 'aria-busy': 'true' } },
    h('p', {}, state.status),
    bar,
  );
}

function renderError(state: TabState): HTMLElement {
  const code = state.error ?? 'no-legal-document';
  const section = h(
    'section',
    { class: 'card error', attrs: { role: 'alert' } },
    h('p', {}, t(ERROR_KEYS[code])),
  );
  if (code === 'pdf-password' && state.pdf) {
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
      const bytes = state.pdf?.bytes;
      if (bytes) void analyzePdfBytes(state, bytes, field.value).then(render);
    });
    if (state.pdf.wrongPassword) append(section, h('p', { class: 'muted' }, t('pdfWrongPassword')));
    append(section, form);
  }
  if (code === 'file-access-required' || code === 'pdf-unreachable') {
    append(section, renderIdle());
  }
  if (code === 'no-legal-document' && state.fallbackBlocks.length > 0) {
    append(
      section,
      button(t('analyzeAnyway'), () => void analyzeAnyway(state)),
    );
  }
  if (state.result && state.doc && code === 'unsupported-language') {
    append(section, h('p', { class: 'muted' }, t('languageUnsupported')));
  }
  return section;
}

function renderStats(state: TabState, result: AnalysisResult): HTMLElement {
  const stats = result.stats;
  const coverage = Math.round(stats.coverage * 100);
  const partial = result.warnings.includes('too-long') || coverage < 100;
  const list = h(
    'ul',
    { class: 'stats' },
    h('li', {}, t('statLength', formatNumber(stats.words), formatNumber(stats.characters))),
    h('li', {}, t('statReading', formatNumber(stats.readingMinutes))),
    h('li', {}, t('statPoints', stats.points.red, stats.points.orange, stats.points.green)),
    h(
      'li',
      {},
      t('statPassages', stats.passages.red + stats.passages.orange + stats.passages.green),
    ),
    h(
      'li',
      { class: partial ? 'warning' : '' },
      partial ? t('statPartial', coverage) : t('statCoverage', coverage),
    ),
  );
  if (state.pdf) {
    append(list, h('li', {}, t('pdfPages', state.pdf.pagesRead, state.pdf.pageCount)));
    if (state.pdf.pagesWithoutText.length > 0) {
      append(
        list,
        h('li', { class: 'warning' }, t('pdfPagesWithoutText', state.pdf.pagesWithoutText.length)),
      );
    }
  }
  return h(
    'section',
    { class: 'card', attrs: { 'aria-labelledby': 'summary-title' } },
    h('h2', { id: 'summary-title' }, t('summaryTitle')),
    list,
  );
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

function renderFinding(state: TabState, group: Finding[]): HTMLElement {
  const [finding] = group;
  if (!finding) return h('div');
  const text = ruleText(finding);
  const feedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const actions = h('div', { class: 'row' });
  if (state.kind === 'html' && state.tabId !== LOCAL_FILE) {
    append(
      actions,
      button(t('showInPage'), () => void highlightInPage(state, finding, feedback)),
    );
    const link = textFragmentUrl(state.url, finding.quote);
    if (link) append(actions, externalLink(link, t('passageLink')));
  } else if (finding.page !== undefined) {
    const link = state.tabId === LOCAL_FILE ? null : pdfPageUrl(state.url, finding.page);
    append(
      actions,
      link
        ? externalLink(link, t('pdfPageLink', finding.page))
        : h('span', { class: 'muted' }, t('pdfPage', finding.page)),
    );
  }
  const item = h(
    'article',
    { class: `finding ${finding.severity}` },
    h(
      'h3',
      {},
      text.label,
      finding.origin === 'ai' ? h('span', { class: 'badge ai' }, t('aiGenerated')) : null,
    ),
    h('p', {}, text.explanation),
    h('blockquote', { attrs: { 'aria-label': t('quoteLabel') } }, finding.quote),
    actions,
    feedback,
  );
  if (group.length > 1) {
    const more = h('details', {}, h('summary', {}, t('morePassages', group.length - 1)));
    for (const other of group.slice(1, 6)) append(more, h('blockquote', {}, other.quote));
    append(item, more);
  }
  return item;
}

function renderFindings(
  state: TabState,
  findings: Finding[],
  titleSuffix: string | null,
): HTMLElement {
  const container = h('div');
  for (const severity of ['red', 'orange', 'green'] as const) {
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
    for (const group of groups.values()) append(section, renderFinding(state, group));
    append(container, section);
  }
  if (findings.length === 0) append(container, h('p', { class: 'card muted' }, t('noFindings')));
  return container;
}

function renderLinks(state: TabState): HTMLElement {
  const list = h('ul', { class: 'links' });
  for (const link of state.links) {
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
          h('span', { class: 'muted' }, `(${t(DOC_TYPE_KEYS[link.type])})`),
        ),
        ' ',
        button(t('openLink'), () => {
          void chrome.tabs.create({ url: link.href });
        }),
      ),
    );
  }
  const section = h(
    'section',
    { class: 'card' },
    h('h2', {}, t('linksTitle')),
    h('p', {}, t('linksIntro')),
    list,
    h('p', { class: 'muted' }, t('openLinkHint')),
  );
  if (state.fallbackBlocks.length > 0)
    append(
      section,
      button(t('analyzeAnyway'), () => void analyzeAnyway(state)),
    );
  return section;
}

function renderConsent(state: TabState): HTMLElement | null {
  if (state.consent.length === 0 && state.unreachable.length === 0) return null;
  const section = h(
    'section',
    { class: 'card', attrs: { 'aria-labelledby': 'consent-title' } },
    h('h2', { id: 'consent-title' }, t('consentTitle')),
  );
  for (const entry of state.consent) {
    const view = entry.consent;
    if (view.cmp) append(section, h('p', {}, t('consentCmp', view.cmp)));
    if (view.cookieWall) append(section, h('p', { class: 'warning' }, t('consentCookieWall')));
    const reports = explainCategories(
      [{ id: 'banner', doc: bannerDocument(view.paragraphs, state.url) }],
      view.toggles
        .filter((toggle) => toggle.kind !== 'terms-acceptance' && toggle.kind !== 'marketing-optin')
        .map((toggle) => ({ title: toggle.title, checked: toggle.checked })),
    );
    append(
      section,
      renderCategories(reports, () => t('catSourceBanner')),
    );
    if (view.toggles.some((toggle) => toggle.kind === 'terms-acceptance')) {
      append(section, h('p', { class: 'muted' }, t('consentTerms')));
    }
    if (settings.flagAsymmetries && view.asymmetries.length > 0) {
      const list = h('ul');
      for (const asymmetry of view.asymmetries) {
        const key = ASYMMETRY_KEYS[asymmetry];
        if (key) append(list, h('li', {}, t(key)));
      }
      append(section, h('h3', {}, t('asymTitle')), list);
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
          button(t('consentApply'), () => void applyInFrame(state, entry).then(render), 'primary'),
        );
      }
      continue;
    }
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
      append(section, h('h3', {}, t('consentChanged')), list);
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
      append(section, h('h3', {}, t('consentFailed')), list);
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
  for (const origin of state.unreachable)
    append(section, h('p', { class: 'muted' }, t('frameUnreachable', origin)));
  return section;
}

function renderAi(state: TabState): HTMLElement | null {
  if (settings.ai.engine === 'rules' || !state.doc || !state.result?.ok) return null;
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
  const ai = state.ai;
  const doc = state.doc;
  switch (ai.phase) {
    case 'idle':
      append(
        section,
        button(t('aiRun'), () => void startAi(state)),
      );
      break;
    case 'download':
      append(
        section,
        h('p', {}, t('aiDownload')),
        button(t('aiDownloadStart'), () => {
          void runAi(state);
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
          button(t('aiSend'), () => void runAi(state), 'primary'),
          button(t('cancel'), () => {
            state.ai = { phase: 'idle' };
            render();
          }),
        ),
      );
      break;
    }
    case 'working': {
      const bar = h('progress', { attrs: { max: '1', 'aria-label': t('aiTitle') } });
      bar.value = ai.progress ?? 0;
      append(section, bar);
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
                state.ai = { phase: granted ? 'preview' : 'error', error: 'ai-permission-missing' };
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
      append(section, renderFindings(state, result.findings, t('aiGenerated')));
      break;
    }
  }
  return section;
}

function renderResult(state: TabState): HTMLElement {
  const result = state.result;
  const doc = state.doc;
  const container = h('div');
  if (!result || !doc) return container;
  append(
    container,
    h(
      'section',
      { class: 'card' },
      h('h2', {}, doc.title || doc.url),
      h(
        'p',
        { class: 'muted' },
        t(DOC_TYPE_KEYS[state.docType]),
        ' · ',
        result.language.toUpperCase(),
        ' · ',
        t('catalogVersion', result.catalogVersion),
      ),
    ),
    renderStats(state, result),
    renderFindings(state, result.findings, null),
  );
  return container;
}

function render(): void {
  const state = current();
  clear(app);
  if (!state || state.phase === 'idle') {
    append(app, renderIdle());
    status.textContent = '';
    return;
  }
  status.textContent = state.phase === 'working' ? state.status : '';
  if (state.phase === 'working') append(app, renderWorking(state));
  if (state.phase === 'error') append(app, renderError(state));
  if (state.phase === 'links') append(app, renderLinks(state));
  if (state.phase === 'result') append(app, renderResult(state));
  if (state.phase !== 'working') {
    append(app, renderConsent(state), renderAi(state));
    if (state.recorded > 0) {
      append(app, h('p', { class: 'muted' }, t('registryRecorded', state.recorded)));
    }
  }
  // Lecture par les tests de bout en bout et par les lecteurs d'écran : état courant résumé.
  app.dataset.phase = state.phase;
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
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_KEY in changes) {
      settings = parseSettings(changes[SETTINGS_KEY].newValue);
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
