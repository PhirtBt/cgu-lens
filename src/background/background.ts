/**
 * Service worker : ouvre le panneau au clic sur l'icône, tient le registre (écrivain unique),
 * met à jour le badge en mode automatique et (dés)enregistre le script de contenu automatique
 * selon les autorisations réellement accordées. Aucun appel réseau.
 */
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

const store = new RegistryStore(chrome.storage.local);
export const AUTO_SCRIPT_ID = 'cgu-lens-auto';
export const AUTO_ORIGINS = ['https://*/*', 'http://*/*'];

// --- Icône et panneau ---------------------------------------------------------------------

async function configureAction(): Promise<void> {
  // Sans panneau latéral (navigateur ancien ou dérivé), l'icône ouvre la même interface en popup.
  const sidePanel = (chrome as { sidePanel?: typeof chrome.sidePanel }).sidePanel;
  if (typeof sidePanel?.open !== 'function') {
    await chrome.action.setPopup({ popup: 'panel.html?popup=1' });
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  // Appel immédiat dans le gestionnaire du clic : Chrome exige un geste de l'utilisateur.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  void chrome.storage.session.set({
    [PENDING_KEY]: { tabId: tab.id, windowId: tab.windowId, at: Date.now() },
  });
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

async function syncAutoMode(): Promise<void> {
  const settings = await loadSettings(chrome.storage.local);
  const granted = await chrome.permissions.contains({ origins: AUTO_ORIGINS });
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [AUTO_SCRIPT_ID] });
  const wanted = settings.autoMode && granted;
  if (wanted && registered.length === 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: AUTO_SCRIPT_ID,
        js: ['content-auto.js'],
        matches: AUTO_ORIGINS,
        allFrames: true,
        runAt: 'document_idle',
        persistAcrossSessions: true,
      },
    ]);
  } else if (!wanted && registered.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [AUTO_SCRIPT_ID] });
  }
  // Autorisation retirée dans chrome://extensions : le réglage suit la réalité.
  if (settings.autoMode && !granted) await saveSettings(chrome.storage.local, { autoMode: false });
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
      const tab = sender.tab;
      if (tab?.id === undefined) {
        sendResponse({ opened: false });
        return false;
      }
      const tabId = tab.id;
      chrome.sidePanel.open({ windowId: tab.windowId }).then(
        () => {
          void chrome.storage.session.set({
            [PENDING_KEY]: { tabId, windowId: tab.windowId, at: Date.now() },
          });
          sendResponse({ opened: true });
        },
        () => {
          sendResponse({ opened: false });
        },
      );
      return true;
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
