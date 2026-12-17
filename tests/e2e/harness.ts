/**
 * Outils des tests de bout en bout : serveur de fixtures local, mandataire qui refuse tout accès
 * réseau, lancement de Chrome avec l'extension construite (dist/) et clic réel sur l'icône.
 *
 * Le clic sur l'icône passe par la commande CDP `Extensions.triggerAction` (Chrome lancé avec
 * --enable-unsafe-extension-debugging) : Chrome exécute l'action de l'extension comme pour un
 * clic, avec l'autorisation temporaire activeTab réelle. Aucun réglage de test n'est ajouté au
 * manifeste.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import type { AddressInfo, Socket } from 'node:net';
import { dirname, extname, join, normalize } from 'node:path';
import {
  chromium,
  type BrowserContext,
  type CDPSession,
  type Page,
  type Worker,
} from '@playwright/test';
import { FORBIDDEN_SELECTOR } from '../shared/forbidden';

export const ROOT = join(import.meta.dirname, '..', '..');
export const DIST = join(ROOT, 'dist');
const FIXTURES = join(ROOT, 'tests', 'fixtures');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

export interface FixtureServer {
  origin: string;
  /** Chemins demandés, dans l'ordre (preuve qu'aucune requête inattendue n'est faite). */
  requests: string[];
  close(): Promise<void>;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function closeServer(server: Server, sockets: Set<Socket>): Promise<void> {
  for (const socket of sockets) socket.destroy();
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}

/** Sert tests/fixtures en lecture seule sur 127.0.0.1 (port libre). */
export async function startFixtureServer(): Promise<FixtureServer> {
  const requests: string[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((req: IncomingMessage, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push(url.pathname);
    const path = normalize(join(FIXTURES, decodeURIComponent(url.pathname)));
    if (!path.startsWith(FIXTURES) || !existsSync(path) || statSync(path).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const port = await listen(server);
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () => closeServer(server, sockets),
  };
}

export interface BlockingProxy {
  port: number;
  /** Toutes les tentatives d'accès au réseau (hors machine locale), refusées. */
  attempts: string[];
  close(): Promise<void>;
}

/** Mandataire HTTP qui refuse toute requête et la note : Chrome n'a aucun accès au réseau. */
export async function startBlockingProxy(): Promise<BlockingProxy> {
  const attempts: string[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((req, res) => {
    attempts.push(`${req.method ?? ''} ${req.url ?? ''}`);
    res.writeHead(403).end('Accès réseau bloqué par le test');
  });
  server.on('connect', (req: IncomingMessage, socket: Socket) => {
    attempts.push(`CONNECT ${req.url ?? ''}`);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const port = await listen(server);
  return { port, attempts, close: () => closeServer(server, sockets) };
}

export interface ExtensionBrowser {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  close(): Promise<void>;
}

/** Chrome for Testing local si présent, sinon le Chromium installé par Playwright. */
function executablePath(): string | undefined {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  return undefined;
}

/**
 * Fonctions de Chrome que Playwright 1.66 désactive déjà (sa liste `disabledFeatures`) : services
 * de Chrome qui contactent Google au démarrage, et réglages propres à l'automatisation.
 */
const PLAYWRIGHT_DISABLED_FEATURES = [
  'AvoidUnnecessaryBeforeUnloadCheckSync',
  'DestroyProfileOnBrowserClose',
  'HttpsUpgrades',
  'HttpsFirstBalancedModeAutoEnable',
  'LensOverlay',
  'MediaRouter',
  'PaintHolding',
  'SuppressFullscreenFromUnfocusedView',
  'ThirdPartyStoragePartitioning',
  'AvoidCorsURLLoaderRestartOnRedirect',
  'TcpPortRandomizationWin',
  'OptimizationHints',
  'NetworkTimeServiceQuerying',
  'AimEnabled',
  'PreconnectToSearch',
  'msForceBrowserSignIn',
  'msEdgeUpdateLaunchServicesPreferredVersion',
];

/**
 * Fonctions de Chrome coupées pendant les tests. En plus de celles de Playwright :
 * AutofillServerCommunication. Sur une page qui contient un formulaire de connexion, Chrome
 * interroge sinon son service de saisie automatique (content-autofill.googleapis.com), même sans
 * l'extension : c'est le trafic du navigateur, pas celui de l'extension, et il masquerait celui
 * qu'on veut voir. Le mandataire bloquant ne doit voir que ce que font la page et l'extension.
 *
 * Chrome n'obéit qu'au dernier --disable-features de sa ligne de commande : la liste de Playwright
 * est donc reprise en entier. Le test « environnement » vérifie qu'elle couvre toujours celle que
 * Playwright passe à Chrome.
 */
export const DISABLED_CHROME_FEATURES = [
  ...PLAYWRIGHT_DISABLED_FEATURES,
  'AutofillServerCommunication',
];

export interface LaunchOptions {
  /** Langue de l'interface de Chrome, donc de l'extension (chrome.i18n). Par défaut : français. */
  language?: 'fr' | 'en';
}

export async function launchWithExtension(
  proxyPort: number,
  { language = 'fr' }: LaunchOptions = {},
): Promise<ExtensionBrowser> {
  const path = executablePath();
  const locale = language === 'fr' ? 'fr-FR' : 'en-US';
  const context = await chromium.launchPersistentContext('', {
    ...(path ? { executablePath: path } : { channel: 'chromium' }),
    headless: true,
    viewport: { width: 1280, height: 900 },
    locale,
    // Sous Linux, Chrome choisit la langue de son interface d'après LANGUAGE/LANG (pas --lang).
    env: {
      ...process.env,
      LANGUAGE: language,
      LANG: language === 'fr' ? 'fr_FR.UTF-8' : 'en_US.UTF-8',
    },
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      '--enable-unsafe-extension-debugging',
      `--proxy-server=http://127.0.0.1:${proxyPort}`,
      `--lang=${locale}`,
      `--disable-features=${DISABLED_CHROME_FEATURES.join(',')}`,
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await waitForWelcomeTab(context, extensionId);
  return { context, worker, extensionId, close: () => context.close() };
}

/**
 * À l'installation, l'extension ouvre son assistant de premier lancement dans un nouvel onglet, qui
 * devient l'onglet actif. Tant qu'il n'est pas ouvert, il peut prendre la place de l'onglet qu'un
 * test vient d'activer, et le clic sur l'icône vise alors l'assistant (constaté : le panneau a
 * analysé l'assistant au lieu de la page) : on l'attend avant de rendre la main aux tests.
 */
async function waitForWelcomeTab(context: BrowserContext, extensionId: string): Promise<void> {
  const url = `chrome-extension://${extensionId}/dashboard.html#bienvenue`;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (context.pages().some((page) => page.url() === url)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`L'assistant de premier lancement ne s'est pas ouvert : ${url}`);
}

/**
 * Identifiant Chrome de l'onglet affiché par `page`. Sans permission « tabs », l'extension ne voit
 * l'adresse d'un onglet qu'après un clic sur son icône (autorisation activeTab) : à appeler après
 * `clickExtensionIcon`.
 */
export async function tabIdOf(browser: ExtensionBrowser, page: Page): Promise<number> {
  const url = page.url();
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const id = await browser.worker.evaluate(async (target) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => t.url === target)?.id ?? null;
    }, url);
    if (id !== null) return id;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Onglet introuvable (aucune autorisation activeTab ?) : ${url}\n${await diagnose(browser)}`,
  );
}

/** État du navigateur joint aux erreurs des tests : onglets, pages ouvertes, mémoire de session. */
async function diagnose(browser: ExtensionBrowser): Promise<string> {
  const tabs = await browser.worker.evaluate(async () =>
    (await chrome.tabs.query({})).map(
      (tab) =>
        `${String(tab.id)} fenêtre ${String(tab.windowId)}${tab.active ? ' active' : ''} ${tab.url ?? '(adresse non accordée)'}`,
    ),
  );
  const session = await browser.worker.evaluate(() => chrome.storage.session.get(null));
  return [
    `Onglets vus par l'extension : ${tabs.join(' ; ')}`,
    `Pages de Chrome : ${(await pageTargets(browser)).join(' ; ')}`,
    `Mémoire de session : ${JSON.stringify(session)}`,
  ].join('\n');
}

/**
 * Cible CDP unique (de type « page » ou « tab ») qui affiche l'adresse de `page`. Les tests
 * donnent une adresse distincte à chaque onglet : deux onglets à la même adresse sont refusés.
 */
async function uniqueTarget(cdp: CDPSession, page: Page, type: 'page' | 'tab'): Promise<string> {
  const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{}] });
  const matches = targetInfos.filter((t) => t.type === type && t.url === page.url());
  const [match] = matches;
  if (!match || matches.length > 1) {
    throw new Error(
      `${String(matches.length)} onglet(s) à l'adresse ${page.url()} : il en faut un`,
    );
  }
  return match.targetId;
}

/** Rend l'onglet de `page` actif dans sa fenêtre (page.bringToFront ne le fait pas sans affichage). */
export async function activateTab(browser: ExtensionBrowser, page: Page): Promise<void> {
  const cdp = await browser.context.browser()?.newBrowserCDPSession();
  if (!cdp) throw new Error('Session CDP du navigateur indisponible');
  await cdp.send('Target.activateTarget', { targetId: await uniqueTarget(cdp, page, 'page') });
  await cdp.detach();
}

/** Clic réel sur l'icône de l'extension pour l'onglet de `page` ; renvoie l'identifiant de l'onglet. */
export async function clickExtensionIcon(browser: ExtensionBrowser, page: Page): Promise<number> {
  // Comme pour un vrai clic, l'action vise l'onglet actif de la fenêtre : on l'active d'abord.
  await activateTab(browser, page);
  const cdp = await browser.context.browser()?.newBrowserCDPSession();
  if (!cdp) throw new Error('Session CDP du navigateur indisponible');
  const targetId = await uniqueTarget(cdp, page, 'tab');
  await cdp.send('Extensions.triggerAction', { id: browser.extensionId, targetId });
  await cdp.detach();
  return tabIdOf(browser, page);
}

/** Adresses des pages ouvertes par Chrome (dont le panneau latéral, invisible pour Playwright). */
export async function pageTargets(browser: ExtensionBrowser): Promise<string[]> {
  const cdp = await browser.context.browser()?.newBrowserCDPSession();
  if (!cdp) return [];
  const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{}] });
  await cdp.detach();
  return targetInfos.filter((target) => target.type === 'page').map((target) => target.url);
}

export interface PanelSummary {
  phase: string;
  error: string | null;
  kind: string;
  docType: string;
  ruleIds: string[];
  quotesExact: boolean | null;
  links: number;
  /** Documents de la vue d'ensemble : celui de la page, puis les documents liés lus. */
  docs: {
    origin: string;
    type: string;
    url: string;
    status: string;
    problem: string | null;
    ruleIds: string[];
    quotesExact: boolean | null;
  }[];
  risk: string;
  consentChanges: number;
  /** Résultat du bouton « Minimum », par cadre (vide tant qu'il n'a pas été cliqué). */
  minimum: {
    status: string;
    clicked: string | null;
    closed: boolean;
    changes: number;
    written: string[];
  }[];
  unreachable: string[];
  recorded: number;
}

/** Attend le résumé publié par le panneau pour cet onglet (analyse terminée). */
export async function waitForSummary(
  browser: ExtensionBrowser,
  tabId: number,
  timeout = 30_000,
): Promise<PanelSummary> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const summary = await browser.worker.evaluate(async (key) => {
      const stored = await chrome.storage.session.get(key);
      return stored[key];
    }, `summary:${tabId}`);
    if (summary && typeof summary === 'object') return summary as PanelSummary;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Aucun résumé d'analyse pour l'onglet ${tabId}\n${await diagnose(browser)}`);
}

export async function clearSummaries(browser: ExtensionBrowser): Promise<void> {
  await browser.worker.evaluate(() => chrome.storage.session.clear());
}

/** Ouvre l'interface du panneau dans un onglet, pour un onglet cible donné. */
export async function openPanelTab(
  browser: ExtensionBrowser,
  tabId: number,
  analyze: boolean,
): Promise<Page> {
  const page = await browser.context.newPage();
  await page.goto(
    `chrome-extension://${browser.extensionId}/panel.html?tabId=${tabId}${analyze ? '&analyze=1' : ''}`,
  );
  return page;
}

// --- Panneau latéral -------------------------------------------------------------------------

/**
 * Accès au vrai panneau latéral ouvert par le clic. Playwright ne le présente pas comme une page :
 * on s'y attache par le protocole CDP (session non aplatie, messages relayés par le navigateur).
 */
export interface SidePanel {
  evaluate<T>(expression: string): Promise<T>;
  /** Clique sur le bouton dont le texte est exactement `label` ; faux s'il n'existe pas. */
  clickButton(label: string, index?: number): Promise<boolean>;
  /** Texte visible de la zone principale du panneau. */
  text(): Promise<string>;
  /** Attend que la zone principale contienne `fragment`. */
  waitForText(fragment: string, timeout?: number): Promise<void>;
  /** Attend qu'un élément du panneau corresponde à `selector`. */
  waitForSelector(selector: string, timeout?: number): Promise<void>;
  /** Choisit des fichiers dans un champ de fichier, comme le sélecteur de fichiers du système. */
  setInputFiles(selector: string, files: string[]): Promise<void>;
  screenshot(path: string): Promise<void>;
  detach(): Promise<void>;
}

interface CdpReply {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

interface EvaluateResult {
  result: { value?: unknown };
  exceptionDetails?: { text: string; exception?: { description?: string } };
}

export async function attachToSidePanel(
  browser: ExtensionBrowser,
  timeout = 10_000,
): Promise<SidePanel> {
  const cdp = await browser.context.browser()?.newBrowserCDPSession();
  if (!cdp) throw new Error('Session CDP du navigateur indisponible');
  const panelUrl = `chrome-extension://${browser.extensionId}/panel.html`;
  const deadline = Date.now() + timeout;
  let targetId: string | undefined;
  while (targetId === undefined) {
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{}] });
    targetId = targetInfos.find((t) => t.type === 'page' && t.url.startsWith(panelUrl))?.targetId;
    if (targetId !== undefined) break;
    if (Date.now() > deadline) throw new Error('Panneau latéral introuvable');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  return createSidePanel(cdp, sessionId);
}

function createSidePanel(cdp: CDPSession, sessionId: string): SidePanel {
  let nextId = 1;
  const waiting = new Map<number, (reply: CdpReply) => void>();
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    if (event.sessionId !== sessionId) return;
    const reply = JSON.parse(event.message) as CdpReply;
    if (reply.id === undefined) return;
    waiting.get(reply.id)?.(reply);
    waiting.delete(reply.id);
  });
  async function send(method: string, params: object): Promise<unknown> {
    const id = nextId++;
    const replied = new Promise<CdpReply>((resolve) => waiting.set(id, resolve));
    await cdp.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({ id, method, params }),
    });
    const reply = await replied;
    if (reply.error) throw new Error(`${method} : ${reply.error.message}`);
    return reply.result;
  }
  async function evaluate<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = (await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as EvaluateResult;
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value as T;
  }
  const text = () => evaluate<string>("document.querySelector('#app')?.innerText ?? ''");
  return {
    evaluate,
    text,
    clickButton: (label, index = 0) =>
      evaluate<boolean>(`(() => {
        const buttons = [...document.querySelectorAll('button')].filter(
          (b) => b.textContent.trim() === ${JSON.stringify(label)},
        );
        const button = buttons[${String(index)}];
        if (!button) return false;
        button.click();
        return true;
      })()`),
    async waitForText(fragment, timeout = 15_000) {
      const deadline = Date.now() + timeout;
      while (!(await text()).includes(fragment)) {
        if (Date.now() > deadline) {
          throw new Error(`Texte absent du panneau : « ${fragment} »\n${await text()}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    },
    async waitForSelector(selector, timeout = 15_000) {
      const deadline = Date.now() + timeout;
      const expression = `document.querySelector(${JSON.stringify(selector)}) !== null`;
      while (!(await evaluate<boolean>(expression))) {
        if (Date.now() > deadline) {
          throw new Error(`Élément absent du panneau : ${selector}\n${await text()}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    },
    async setInputFiles(selector, files) {
      const { root } = (await send('DOM.getDocument', { depth: 0 })) as {
        root: { nodeId: number };
      };
      const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector })) as {
        nodeId: number;
      };
      if (nodeId === 0) throw new Error(`Champ introuvable dans le panneau : ${selector}`);
      await send('DOM.setFileInputFiles', { files, nodeId });
    },
    async screenshot(path) {
      const { data } = (await send('Page.captureScreenshot', { format: 'png' })) as {
        data: string;
      };
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(data, 'base64'));
    },
    async detach() {
      await cdp.detach();
    },
  };
}

// --- Enregistreur d'interactions ---------------------------------------------------------------

export interface RecordedClick {
  tag: string;
  id: string;
  role: string;
  type: string;
  text: string;
  /** L'élément cliqué est (ou est dans) un bouton, un lien ou un contrôle d'envoi. */
  forbidden: boolean;
}

export interface Interactions {
  clicks: RecordedClick[];
  submits: string[];
}

/**
 * Note, dans le monde de la page, chaque clic et chaque envoi de formulaire, y compris dans les
 * Shadow DOM fermés (attachShadow est observé avant tout script de la page). Les événements DOM
 * sont communs à tous les mondes : un clic émis par l'extension est vu ici.
 */
export async function recordInteractions(page: Page): Promise<void> {
  await page.addInitScript((forbiddenSelector: string) => {
    const log = { clicks: [] as unknown[], submits: [] as string[] };
    Object.defineProperty(window, '__interactions', { value: log });
    // Phase de capture : chaque racine (document, puis Shadow DOM de plus en plus profonds) voit
    // l'événement à son tour ; la dernière vue est la plus précise (cible réelle, même en mode fermé).
    const indexOf = new WeakMap<Event, number>();
    const describe = (event: Event) => {
      const target = event.composedPath()[0];
      if (!(target instanceof Element)) return;
      const entry = {
        tag: target.tagName.toLowerCase(),
        id: target.id,
        role: target.getAttribute('role') ?? '',
        type: target.getAttribute('type') ?? '',
        text: target.textContent.trim().slice(0, 80),
        forbidden: target.closest(forbiddenSelector) !== null,
      };
      const index = indexOf.get(event);
      if (index === undefined) {
        indexOf.set(event, log.clicks.length);
        log.clicks.push(entry);
      } else {
        log.clicks[index] = entry;
      }
    };
    const listen = (root: Document | ShadowRoot) => {
      root.addEventListener('click', describe, { capture: true });
      root.addEventListener(
        'submit',
        (event) => {
          log.submits.push((event.target as HTMLFormElement | null)?.id ?? '?');
        },
        { capture: true },
      );
    };
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'attachShadow')?.value as
      ((this: Element, init: ShadowRootInit) => ShadowRoot) | undefined;
    if (!original) throw new Error('attachShadow indisponible');
    Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
      const root = original.call(this, init);
      listen(root);
      return root;
    };
    listen(document);
  }, FORBIDDEN_SELECTOR);
}

export function interactionsOf(page: Page): Promise<Interactions> {
  return page.evaluate(
    () => (window as unknown as { __interactions: Interactions }).__interactions,
  );
}
