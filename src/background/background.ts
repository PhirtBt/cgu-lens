/**
 * Service worker : affiche le pop-up au clic sur l'icône (le panneau latéral sert aux Détails),
 * analyse les documents lus par le pop-up, tient le registre (écrivain unique), met à jour le
 * badge en mode automatique et (dés)enregistre le script de contenu automatique selon les
 * autorisations réellement accordées. Aucun appel réseau.
 */
import { analyzeDocument } from '../analyzer/analyze';
import { buildDocument } from '../analyzer/text';
import { cookieObservations, type CookieLike } from '../registry/cookies';
import {
  mergeImported,
  parseRegistryExport,
  recordObservations,
  removeEntries,
  sanitizeObservations,
  type Observation,
} from '../registry/registry';
import { ReadOnlyRegistryError, RegistryStore } from '../registry/store';
import { t } from '../shared/i18n';
import { PENDING_KEY, parseToBackground, type ToBackground } from '../shared/messages';
import { SETTINGS_KEY, loadSettings, saveSettings } from '../shared/settings';
import { docFacts } from '../verdict/verdict';

const store = new RegistryStore(chrome.storage.local);
export const AUTO_SCRIPT_ID = 'cgu-lens-auto';
/** Sites déjà présentés par le pop-up automatique pendant la session (un pop-up par site). */
const POPUP_SEEN_KEY = 'popupSeen';

// --- Icône et panneau ---------------------------------------------------------------------

async function configureAction(): Promise<void> {
  // Sans panneau latéral (navigateur ancien ou dérivé), l'icône ouvre la même interface en popup.
  const sidePanel = (chrome as { sidePanel?: typeof chrome.sidePanel }).sidePanel;
  if (typeof sidePanel?.open !== 'function') {
    await chrome.action.setPopup({ popup: 'panel.html?popup=1' });
  }
}

/** Pages où un script ne peut pas s'exécuter, et PDF : le panneau s'ouvre directement. */
const PANEL_ONLY =
  /^(?:chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source|data|blob|file):|^https:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)\//i;

export function opensPanelDirectly(url: string | undefined): boolean {
  if (!url || PANEL_ONLY.test(url)) return true;
  try {
    return /\.pdf$/i.test(new URL(url).pathname);
  } catch {
    return true;
  }
}

function openPanel(tabId: number, windowId: number): Promise<boolean> {
  // Appel immédiat dans le gestionnaire du clic : Chrome exige un geste de l'utilisateur.
  const opened = chrome.sidePanel.open({ windowId }).then(
    () => true,
    () => false,
  );
  void chrome.storage.session.set({ [PENDING_KEY]: { tabId, windowId, at: Date.now() } });
  return opened;
}

/** Dernier échec d'ouverture du pop-up (mémoire de session, locale ; diagnostic des essais). */
function noteFailure(tabId: number, reason: string): Promise<void> {
  return chrome.storage.session.set({ popupFailure: { tabId, reason } }).catch(() => undefined);
}

/** Injecte le script de contenu puis ouvre le pop-up ; vrai s'il est affiché. */
async function injectPopup(tabId: number): Promise<boolean> {
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ['content.js'],
  });
  const [reply] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: () => {
      const api = (
        globalThis as unknown as {
          __cguLens?: { showPopup(trigger: 'icon' | 'auto'): Promise<boolean> };
        }
      ).__cguLens;
      return api ? api.showPopup('icon') : false;
    },
  });
  return reply?.result === true;
}

/** Essais d'injection après un clic : l'autorisation activeTab arrive parfois un instant après. */
const INJECT_ATTEMPTS = 3;
const INJECT_RETRY_MS = 200;

/** Pop-up dans la page (autorisation activeTab du clic) ; à défaut, Détails dans un onglet. */
async function showPopupInTab(tabId: number): Promise<void> {
  let reason = '';
  for (let attempt = 1; attempt <= INJECT_ATTEMPTS; attempt++) {
    try {
      if (await injectPopup(tabId)) return;
      reason = 'pop-up refusé par la page';
      break;
    } catch (error) {
      // Page inaccessible aux scripts (ou autorisation pas encore posée) : nouvel essai, puis
      // les Détails s'ouvrent dans un onglet.
      reason = error instanceof Error ? error.message : String(error);
      if (attempt < INJECT_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, INJECT_RETRY_MS));
      }
    }
  }
  await noteFailure(tabId, reason);
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`panel.html?tabId=${String(tabId)}&analyze=1`),
  });
}

chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  if (opensPanelDirectly(tab.url)) {
    void openPanel(tab.id, tab.windowId);
    return;
  }
  void showPopupInTab(tab.id);
});

// --- Registre -----------------------------------------------------------------------------

async function record(values: unknown[]): Promise<number> {
  const observations = sanitizeObservations(values);
  if (observations.length === 0) return 0;
  const settings = await loadSettings(chrome.storage.local);
  if (!settings.recordRegistry) return 0;
  try {
    await store.update((data) => recordObservations(data, observations));
    return observations.length;
  } catch (error) {
    if (error instanceof ReadOnlyRegistryError) return 0;
    throw error;
  }
}

// Cookies (mode automatique, autorisation « cookies » accordée) : relevés regroupés.
let cookieBatch: CookieLike[] = [];
let cookieTimer: ReturnType<typeof setTimeout> | undefined;

function onCookieChanged(info: chrome.cookies.CookieChangeInfo): void {
  if (info.removed) return;
  cookieBatch.push(info.cookie);
  cookieTimer ??= setTimeout(() => {
    const batch = cookieBatch;
    cookieBatch = [];
    cookieTimer = undefined;
    void loadSettings(chrome.storage.local).then((settings) => {
      if (!settings.autoMode) return;
      const observations: Observation[] = cookieObservations(batch, new Date().toISOString());
      return record(observations);
    });
  }, 5_000);
}

let cookieListener = false;
function watchCookies(): void {
  // chrome.cookies n'existe qu'une fois l'autorisation facultative « cookies » accordée.
  const cookiesApi = (chrome as { cookies?: typeof chrome.cookies }).cookies;
  if (cookieListener || !cookiesApi) return;
  cookiesApi.onChanged.addListener(onCookieChanged);
  cookieListener = true;
}

// --- Mode automatique ---------------------------------------------------------------------

/** Adresses accordées pour le mode automatique (tous les sites, ou certains seulement). */
async function grantedOrigins(): Promise<string[]> {
  const all = await chrome.permissions.getAll();
  return (all.origins ?? []).filter(
    (origin) => origin === '<all_urls>' || /^(?:https?|\*):\/\//.test(origin),
  );
}

async function syncAutoMode(): Promise<void> {
  const settings = await loadSettings(chrome.storage.local);
  const origins = await grantedOrigins();
  const [registered] = await chrome.scripting.getRegisteredContentScripts({
    ids: [AUTO_SCRIPT_ID],
  });
  const wanted = settings.autoMode && origins.length > 0;
  const same =
    registered?.matches?.length === origins.length &&
    origins.every((origin) => registered.matches?.includes(origin));
  if (registered && (!wanted || !same)) {
    await chrome.scripting.unregisterContentScripts({ ids: [AUTO_SCRIPT_ID] });
  }
  if (wanted && (!registered || !same)) {
    await chrome.scripting.registerContentScripts([
      {
        id: AUTO_SCRIPT_ID,
        js: ['content-auto.js'],
        matches: origins,
        allFrames: true,
        runAt: 'document_idle',
        persistAcrossSessions: true,
      },
    ]);
  }
  // Autorisation retirée dans chrome://extensions : le réglage suit la réalité.
  if (settings.autoMode && origins.length === 0) {
    await saveSettings(chrome.storage.local, { autoMode: false });
  }
  watchCookies();
}

async function setBadge(tabId: number, message: Extract<ToBackground, { type: 'detected' }>) {
  const text = message.verdict === 'legal-document' ? '!' : message.consent ? '•' : '';
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#1d4ed8' });
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setTitle({
    tabId,
    title: text === '' ? t('actionTitle') : t('actionTitleDetected'),
  });
}

// --- Messages -----------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const message = parseToBackground(raw);
  if (!message) return false;
  switch (message.type) {
    case 'record':
      record(message.observations).then(
        (recorded) => {
          sendResponse({ recorded });
        },
        () => {
          sendResponse({ recorded: 0 });
        },
      );
      return true;
    case 'detected': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined && sender.frameId === 0) void setBadge(tabId, message);
      return false;
    }
    case 'open-panel': {
      // Clic sur « Détails » dans le pop-up : le geste de la personne accompagne le message.
      const tab = sender.tab;
      if (tab?.id === undefined) {
        sendResponse({ opened: false });
        return false;
      }
      void openPanel(tab.id, tab.windowId).then((opened) => {
        sendResponse({ opened });
      });
      return true;
    }
    case 'open-dashboard':
      void chrome.runtime.openOptionsPage();
      return false;
    case 'analyze': {
      // Analyse hors du fil de la page ; seuls les identifiants, gravités et citations repartent
      // (avec la phrase entière d'une citation coupée, pour le calibrage du verdict).
      const doc = buildDocument(message.blocks, {
        url: message.url,
        title: message.title,
        kind: 'html',
      });
      sendResponse({ facts: docFacts(doc, analyzeDocument(doc)) });
      return false;
    }
    case 'popup-once': {
      const origin = message.origin;
      void chrome.storage.session.get(POPUP_SEEN_KEY).then(async (stored) => {
        const seen = Array.isArray(stored[POPUP_SEEN_KEY])
          ? (stored[POPUP_SEEN_KEY] as unknown[])
          : [];
        const first = !seen.includes(origin);
        if (first) {
          await chrome.storage.session.set({ [POPUP_SEEN_KEY]: [...seen, origin].slice(-500) });
        }
        sendResponse({ first });
      });
      return true;
    }
    case 'minimum-frames': {
      const tabId = sender.tab?.id;
      if (tabId === undefined) {
        sendResponse({ results: [] });
        return false;
      }
      chrome.scripting
        .executeScript({
          target: { tabId, allFrames: true },
          func: () => {
            const api = (globalThis as unknown as { __cguLens?: { minimum(): Promise<unknown> } })
              .__cguLens;
            return window.top === window || !api ? null : api.minimum();
          },
        })
        .then(
          (results) => {
            sendResponse({ results: results.map((result) => result.result ?? null) });
          },
          () => {
            sendResponse({ results: [] });
          },
        );
      return true;
    }
    case 'popup-verdict': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined && sender.frameId === 0) {
        void chrome.storage.session.set({ [`verdict:${String(tabId)}`]: message.summary });
      }
      return false;
    }
    case 'registry-remove':
      store
        .update((data) => removeEntries(data, message.ids))
        .then(
          () => {
            sendResponse({ ok: true });
          },
          () => {
            sendResponse({ ok: false });
          },
        );
      return true;
    case 'registry-import': {
      const parsed = parseRegistryExport(message.text);
      if (!parsed.ok) {
        sendResponse({ ok: false, error: parsed.error, details: parsed.details });
        return false;
      }
      let counts = { added: 0, updated: 0 };
      store
        .update((data) => {
          const merged = mergeImported(data, parsed.entries);
          counts = { added: merged.added, updated: merged.updated };
          return merged.data;
        })
        .then(
          () => {
            sendResponse({ ok: true, ...counts });
          },
          () => {
            sendResponse({ ok: false, error: 'read-only', details: [] });
          },
        );
      return true;
    }
    case 'registry-clear':
      store.clear().then(
        () => {
          sendResponse({ ok: true });
        },
        () => {
          sendResponse({ ok: false });
        },
      );
      return true;
    case 'sync-auto-mode':
      syncAutoMode().then(
        () => {
          sendResponse({ ok: true });
        },
        () => {
          sendResponse({ ok: false });
        },
      );
      return true;
  }
});

chrome.runtime.onInstalled.addListener((details) => {
  void configureAction();
  void syncAutoMode();
  if (details.reason === 'install') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html#bienvenue') });
  }
});

chrome.runtime.onStartup.addListener(() => {
  void configureAction();
  void syncAutoMode();
});

chrome.permissions.onAdded.addListener(() => void syncAutoMode());
chrome.permissions.onRemoved.addListener(() => void syncAutoMode());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) void syncAutoMode();
});

watchCookies();
