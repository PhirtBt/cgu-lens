/**
 * Tableau de bord : registre des autorisations (recherche, tri, filtres, révocation, export et
 * import JSON, saisie manuelle, « Tout effacer »), assistant de premier lancement, réglages
 * (mode automatique, option IA) et informations sur les données et licences.
 *
 * Toutes les autorisations facultatives sont demandées ici, dans le gestionnaire d'un clic,
 * avec une explication affichée avant la demande.
 */
import { CATALOG_VERSION, RULES } from '../analyzer/rules';
import { builtinAvailability, findLanguageModel } from '../llm/chrome-builtin';
import type { EngineId } from '../llm/engine';
import { buildPrompt } from '../llm/prompt';
import {
  REMOTE_PRESETS,
  endpointOrigin,
  hostPermissionPattern,
  previewRemoteRequest,
  type RemoteConfig,
  type RemoteFormat,
} from '../llm/remote';
import { extensionObservations } from '../registry/collect';
import { COOKIE_DB_INFO, classifyCookie, cookieObservations } from '../registry/cookies';
import { OAUTH_PROVIDERS, REVOCATION_PAGES_VERIFIED_ON } from '../registry/providers';
import {
  exportRegistry,
  filterEntries,
  sortEntries,
  type Observation,
  type SortDirection,
  type SortKey,
} from '../registry/registry';
import { performRevoke, revokeActionFor, type RevokeApi } from '../registry/revoke';
import { RegistryStore } from '../registry/store';
import {
  ENTRY_SOURCES,
  ENTRY_TYPES,
  INTRUSIVENESS_LEVELS,
  type EntryType,
  type Intrusiveness,
  type RegistryData,
  type RegistryEntry,
} from '../registry/types';
import { formatDate, formatNumber, t, uiLanguage, type MessageKey } from '../shared/i18n';
import {
  DEFAULT_SETTINGS,
  MOTIONS,
  SETTINGS_KEY,
  THEMES,
  loadSettings,
  parseSettings,
  saveSettings,
  type Settings,
} from '../shared/settings';
import { append, button, clear, externalLink, h } from './dom';
import { applyAppearance, holdButton } from './motion';

const AUTO_ORIGINS = ['https://*/*', 'http://*/*'];
const store = new RegistryStore(chrome.storage.local);
let settings: Settings = DEFAULT_SETTINGS;

function requireElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément manquant : ${id}`);
  return element;
}

const main = requireElement('main');
const live = requireElement('live');

function announce(message: string): void {
  live.textContent = message;
}

function send(message: object): Promise<unknown> {
  return chrome.runtime.sendMessage(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function record(observations: Observation[]): Promise<number> {
  if (observations.length === 0) return 0;
  const reply = await send({ type: 'record', observations });
  return isRecord(reply) && typeof reply.recorded === 'number' ? reply.recorded : 0;
}

function typeLabel(type: EntryType): string {
  return t(`type_${type.replace(/-/g, '_')}` as MessageKey);
}

function intrusivenessLabel(level: Intrusiveness): string {
  return t(`intrusiveness_${level}` as MessageKey);
}

// --- Registre -----------------------------------------------------------------------------

interface RegistryView {
  text: string;
  type: EntryType | '';
  source: string;
  minIntrusiveness: number;
  sort: SortKey;
  direction: SortDirection;
}

const view: RegistryView = {
  text: '',
  type: '',
  source: '',
  minIntrusiveness: 1,
  sort: 'lastSeen',
  direction: 'desc',
};

function chromeRevokeApi(): RevokeApi {
  return {
    async getAllCookies(domain) {
      return chrome.cookies.getAll({ domain });
    },
    removeCookie(details) {
      return chrome.cookies.remove(details);
    },
    disableExtension(id) {
      return chrome.management.setEnabled(id, false);
    },
    openTab(url) {
      return chrome.tabs.create({ url });
    },
  };
}

/** Demande, dans le clic, l'autorisation facultative nécessaire à la révocation. */
async function ensureRevokePermission(entry: RegistryEntry): Promise<boolean> {
  const action = revokeActionFor(entry);
  let request: chrome.permissions.Permissions | null = null;
  if (action.kind === 'cookies') {
    request = {
      permissions: ['cookies'],
      origins: [`*://*.${action.domain}/*`, `*://${action.domain}/*`],
    };
  } else if (action.kind === 'extension') {
    request = { permissions: ['management'] };
  }
  if (!request) return true;
  return (
    (await chrome.permissions.contains(request)) || (await chrome.permissions.request(request))
  );
}

async function revoke(entry: RegistryEntry, feedback: HTMLElement): Promise<void> {
  const action = revokeActionFor(entry);
  if (!(await ensureRevokePermission(entry))) {
    feedback.textContent = t('wizPermissionDenied');
    return;
  }
  const result = await performRevoke(entry, chromeRevokeApi());
  if (!result.ok) {
    feedback.textContent =
      result.reason === 'failed'
        ? t('regRevokeFailed', result.message ?? '')
        : t('regRevokeContact');
    return;
  }
  if (result.kind === 'cookies') {
    feedback.textContent = t('regCookiesRemoved', result.removed);
    await send({ type: 'registry-remove', ids: [entry.id] });
  } else if (result.kind === 'extension') {
    feedback.textContent = t('regRevokeDone');
    await send({ type: 'registry-remove', ids: [entry.id] });
  } else {
    feedback.textContent =
      action.kind === 'page' && action.menuPath
        ? t('regMenuPath', action.menuPath)
        : t('regRevokeDone');
  }
  announce(feedback.textContent);
}

function entryRow(entry: RegistryEntry): HTMLTableRowElement {
  const feedback = h('span', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const action = revokeActionFor(entry);
  const actions = h('td', { class: 'actions' });
  const holdLabels = (label: string) => ({ label, hint: t('holdHint'), again: t('holdAgain') });
  if (action.kind === 'none') {
    append(actions, h('span', { class: 'muted' }, t('regRevokeContact')));
  } else if (action.kind === 'cookies' || action.kind === 'extension') {
    // Suppression de cookies ou désactivation d'une extension : appui long pour confirmer.
    const revokeButton = holdButton(
      holdLabels(t('regRevoke')),
      () => void revoke(entry, feedback).then(renderRegistry),
      'danger',
    );
    revokeButton.title =
      action.kind === 'cookies'
        ? t('regRevokeCookies', entry.label)
        : t('regRevokeExtension', entry.label);
    append(actions, revokeButton);
  } else {
    append(
      actions,
      button(t('regRevoke'), () => void revoke(entry, feedback).then(renderRegistry)),
    );
  }
  append(
    actions,
    holdButton(holdLabels(t('regRemove')), () => {
      void send({ type: 'registry-remove', ids: [entry.id] }).then(renderRegistry);
    }),
    feedback,
  );
  return h(
    'tr',
    {},
    h('td', {}, entry.site),
    h('td', {}, typeLabel(entry.type)),
    h('td', {}, entry.label, entry.note ? h('div', { class: 'muted' }, entry.note) : null),
    h(
      'td',
      { class: `level level-${entry.intrusiveness}` },
      intrusivenessLabel(entry.intrusiveness),
    ),
    h('td', {}, t(`confidence_${entry.confidence}` as MessageKey)),
    h('td', {}, t(`source_${entry.source}` as MessageKey)),
    h('td', {}, formatDate(entry.firstSeen)),
    h('td', {}, formatDate(entry.lastSeen)),
    actions,
  );
}

function select(
  id: string,
  label: string,
  options: [string, string][],
  value: string,
  onChange: (v: string) => void,
): HTMLElement {
  const element = h('select', { id });
  for (const [optionValue, optionLabel] of options) {
    const option = h('option', { attrs: { value: optionValue } }, optionLabel);
    option.selected = optionValue === value;
    append(element, option);
  }
  element.addEventListener('change', () => {
    onChange(element.value);
  });
  return h('label', { class: 'field' }, h('span', {}, label), element);
}

function downloadJson(data: RegistryData): void {
  const text = `${JSON.stringify(exportRegistry(data, new Date()), null, 2)}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = h('a', {
    attrs: {
      href: url,
      download: `cgu-lens-registre-${new Date().toISOString().slice(0, 10)}.json`,
    },
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

function importForm(): HTMLElement {
  const input = h('input', {
    id: 'import-file',
    class: 'visually-hidden',
    attrs: { type: 'file', accept: 'application/json,.json' },
  });
  const feedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then(async (text) => {
      const reply = await send({ type: 'registry-import', text });
      if (isRecord(reply) && reply.ok === true) {
        feedback.textContent = t('regImported', Number(reply.added), Number(reply.updated));
        await renderRegistry();
      } else {
        const error = isRecord(reply) && typeof reply.error === 'string' ? reply.error : 'invalid';
        const details =
          isRecord(reply) && Array.isArray(reply.details) ? reply.details.join(' ; ') : '';
        feedback.textContent = t('regImportError', `${error} ${details}`.trim());
      }
      announce(feedback.textContent);
      input.value = '';
    });
  });
  return h(
    'div',
    {},
    h('label', { class: 'file-button', attrs: { for: 'import-file' } }, t('regImport')),
    input,
    feedback,
  );
}

function manualForm(): HTMLElement {
  const site = h('input', {
    id: 'add-site',
    attrs: { type: 'text', required: 'required', placeholder: 'exemple.fr' },
  });
  const label = h('input', {
    id: 'add-label',
    attrs: { type: 'text', required: 'required', maxlength: '200' },
  });
  const note = h('input', { id: 'add-note', attrs: { type: 'text', maxlength: '1000' } });
  const type = h('select', { id: 'add-type' });
  for (const entryType of ENTRY_TYPES.filter((value) => value !== 'extension')) {
    append(type, h('option', { attrs: { value: entryType } }, typeLabel(entryType)));
  }
  const provider = h('select', { id: 'add-provider' });
  for (const known of OAUTH_PROVIDERS)
    append(provider, h('option', { attrs: { value: known.id } }, known.name));
  const level = h('select', { id: 'add-level' });
  for (const value of INTRUSIVENESS_LEVELS) {
    append(level, h('option', { attrs: { value: String(value) } }, intrusivenessLabel(value)));
  }
  level.value = '2';
  const feedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const form = h(
    'form',
    { class: 'grid' },
    h('label', { class: 'field' }, h('span', {}, t('addType')), type),
    h('label', { class: 'field' }, h('span', {}, t('addProvider')), provider),
    h('label', { class: 'field' }, h('span', {}, t('regSite')), site),
    h('label', { class: 'field' }, h('span', {}, t('regLabel')), label),
    h('label', { class: 'field' }, h('span', {}, t('regIntrusiveness')), level),
    h('label', { class: 'field' }, h('span', {}, t('addNote')), note),
    h('button', { attrs: { type: 'submit' } }, t('addSubmit')),
    feedback,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const entryType = ENTRY_TYPES.find((value) => value === type.value) ?? 'terms-acceptance';
    const intrusiveness = INTRUSIVENESS_LEVELS.find((value) => String(value) === level.value) ?? 2;
    const observation: Observation = {
      type: entryType,
      site: site.value.trim(),
      key: entryType === 'oauth' ? provider.value : 'manual',
      label: label.value.trim(),
      confidence: 'declared',
      intrusiveness,
      at: new Date().toISOString(),
      source: 'manual',
    };
    if (note.value.trim()) observation.note = note.value.trim();
    void record([observation]).then(async (count) => {
      feedback.textContent = count > 0 ? t('addDone') : t('addInvalid');
      announce(feedback.textContent);
      if (count > 0) {
        form.reset();
        await renderRegistry();
      }
    });
  });
  return h('details', {}, h('summary', {}, t('regAdd')), form);
}

const registrySection = h('section', {
  id: 'registre',
  class: 'view',
  attrs: { 'aria-labelledby': 'registre-title' },
});
/**
 * Formulaires d'import et d'ajout créés une seule fois : le tableau est reconstruit à chaque
 * changement, eux gardent leur état (section ouverte, message de confirmation).
 */
const importBox = importForm();
const manualBox = manualForm();

/** « Tout effacer » : appui long pour confirmer, l'effacement est définitif. */
function clearButton(): HTMLButtonElement {
  const control = holdButton(
    { label: t('regClear'), hint: t('holdHint'), again: t('holdAgain') },
    () => {
      void send({ type: 'registry-clear' }).then(async () => {
        announce(t('regCleared'));
        await renderRegistry();
      });
    },
    'danger',
  );
  control.title = t('regClearConfirm');
  return control;
}

async function renderRegistry(): Promise<void> {
  const loaded = await store.load();
  const data = loaded.data;
  clear(registrySection);
  const query = {
    text: view.text,
    ...(view.type ? { types: [view.type] } : {}),
    ...(view.source ? { sources: ENTRY_SOURCES.filter((s) => s === view.source) } : {}),
    minIntrusiveness: INTRUSIVENESS_LEVELS.find((level) => level === view.minIntrusiveness) ?? 1,
  };
  const entries = sortEntries(filterEntries(data.entries, query), view.sort, view.direction);
  const search = h('input', {
    id: 'reg-search',
    attrs: { type: 'search', value: view.text, placeholder: t('regSearchPlaceholder') },
  });
  search.addEventListener('input', () => {
    view.text = search.value;
    void renderRegistry().then(() => {
      const again = document.getElementById('reg-search');
      if (again instanceof HTMLInputElement) {
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
      }
    });
  });
  const table = h(
    'table',
    {},
    h('caption', { class: 'visually-hidden' }, t('tabRegistry')),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        ...(
          [
            'regSite',
            'regType',
            'regLabel',
            'regIntrusiveness',
            'regConfidence',
            'regSource',
            'regFirstSeen',
            'regLastSeen',
            'regActions',
          ] as const
        ).map((key) => h('th', { attrs: { scope: 'col' } }, t(key))),
      ),
    ),
    h('tbody', {}, ...entries.map(entryRow)),
  );
  append(
    registrySection,
    h('h2', { id: 'registre-title' }, t('tabRegistry')),
    h('p', {}, t('regIntro')),
    h('p', { class: 'notice' }, t('regLimits')),
    loaded.warning === 'quarantined' ? h('p', { class: 'warning' }, t('regQuarantined')) : null,
    loaded.warning === 'newer-version' ? h('p', { class: 'warning' }, t('regNewer')) : null,
    h(
      'div',
      { class: 'toolbar' },
      h('label', { class: 'field search-expand' }, h('span', {}, t('regSearch')), search),
      select(
        'reg-type',
        t('regType'),
        [
          ['', t('regAll')],
          ...ENTRY_TYPES.map((type): [string, string] => [type, typeLabel(type)]),
        ],
        view.type,
        (value) => {
          view.type = ENTRY_TYPES.find((type) => type === value) ?? '';
          void renderRegistry();
        },
      ),
      select(
        'reg-source',
        t('regSource'),
        [
          ['', t('regAll')],
          ...ENTRY_SOURCES.map((source): [string, string] => [
            source,
            t(`source_${source}` as MessageKey),
          ]),
        ],
        view.source,
        (value) => {
          view.source = value;
          void renderRegistry();
        },
      ),
      select(
        'reg-level',
        t('regMinIntrusiveness'),
        INTRUSIVENESS_LEVELS.map((level): [string, string] => [
          String(level),
          intrusivenessLabel(level),
        ]),
        String(view.minIntrusiveness),
        (value) => {
          view.minIntrusiveness = Number(value);
          void renderRegistry();
        },
      ),
      select(
        'reg-sort',
        t('regSort'),
        [
          ['lastSeen:desc', t('sortLastSeen')],
          ['firstSeen:asc', t('sortFirstSeen')],
          ['intrusiveness:desc', t('sortIntrusiveness')],
          ['site:asc', t('sortSite')],
          ['type:asc', t('sortType')],
          ['confidence:desc', t('sortConfidence')],
        ],
        `${view.sort}:${view.direction}`,
        (value) => {
          const [key, direction] = value.split(':');
          const keys: readonly SortKey[] = [
            'lastSeen',
            'firstSeen',
            'site',
            'type',
            'intrusiveness',
            'confidence',
          ];
          view.sort = keys.find((k) => k === key) ?? 'lastSeen';
          view.direction = direction === 'asc' ? 'asc' : 'desc';
          void renderRegistry();
        },
      ),
    ),
    h('p', { class: 'muted' }, t('regCount', entries.length, data.entries.length)),
    entries.length === 0 ? h('p', {}, t('regEmpty')) : h('div', { class: 'table-wrap' }, table),
    h(
      'div',
      { class: 'row' },
      button(t('regExport'), () => {
        downloadJson(data);
      }),
      importBox,
      clearButton(),
    ),
    manualBox,
  );
}

// --- Assistant de premier lancement -------------------------------------------------------

const wizardSection = h('section', {
  id: 'bienvenue',
  class: 'view',
  attrs: { 'aria-labelledby': 'bienvenue-title' },
});

async function inventoryExtensions(feedback: HTMLElement): Promise<void> {
  const granted = await chrome.permissions.request({ permissions: ['management'] });
  if (!granted) {
    feedback.textContent = t('wizPermissionDenied');
    return;
  }
  const infos = await chrome.management.getAll();
  const count = await record(
    extensionObservations(infos, chrome.runtime.id, new Date().toISOString()),
  );
  feedback.textContent = t('wizExtensionsDone', count);
  announce(feedback.textContent);
}

async function inventoryCookies(feedback: HTMLElement): Promise<void> {
  const granted = await chrome.permissions.request({
    permissions: ['cookies'],
    origins: AUTO_ORIGINS,
  });
  if (!granted) {
    feedback.textContent = t('wizPermissionDenied');
    return;
  }
  const cookies = await chrome.cookies.getAll({});
  const observations = cookieObservations(cookies, new Date().toISOString());
  const reliability = { exact: 0, pattern: 0, unknown: 0 };
  for (const cookie of cookies) reliability[classifyCookie(cookie.name).reliability]++;
  await record(observations);
  const sites = new Set(observations.map((o) => o.site)).size;
  feedback.textContent = `${t('wizCookiesDone', sites, cookies.length)} ${t('wizCookiesReliability', reliability.exact, reliability.pattern, reliability.unknown)}`;
  announce(feedback.textContent);
  if (!settings.autoMode) {
    append(
      feedback.parentElement ?? feedback,
      button(t('wizDropAccess'), () => {
        void chrome.permissions.remove({ origins: AUTO_ORIGINS }).then(() => {
          announce(t('wizAccessDropped'));
        });
      }),
    );
  }
}

function renderWizard(): void {
  clear(wizardSection);
  const extFeedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const cookieFeedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const autoFeedback = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' } });
  const providers = h('ul', { class: 'providers' });
  for (const provider of OAUTH_PROVIDERS) {
    append(
      providers,
      h(
        'li',
        {},
        externalLink(provider.revokeUrl, provider.name),
        provider.menuPath ? h('span', { class: 'muted' }, ` — ${provider.menuPath}`) : null,
        provider.verified ? null : h('span', { class: 'warning' }, ` (${t('wizNotVerified')})`),
      ),
    );
  }
  append(
    wizardSection,
    h('h2', { id: 'bienvenue-title' }, t('tabWizard')),
    h('p', {}, t('wizIntro')),
    h('h3', {}, `1. ${t('wizExtensionsTitle')}`),
    h('p', {}, t('wizExtensionsText')),
    button(t('wizExtensionsButton'), () => void inventoryExtensions(extFeedback)),
    extFeedback,
    h('h3', {}, `2. ${t('wizCookiesTitle')}`),
    h('p', {}, t('wizCookiesText')),
    h(
      'div',
      {},
      button(t('wizCookiesButton'), () => void inventoryCookies(cookieFeedback)),
      cookieFeedback,
    ),
    h('h3', {}, `3. ${t('wizAccountsTitle')}`),
    h('p', {}, t('wizAccountsText')),
    h('p', { class: 'muted' }, t('wizVerified', REVOCATION_PAGES_VERIFIED_ON)),
    providers,
    h('h3', {}, `4. ${t('wizModeTitle')}`),
    h('p', {}, t('wizModeText')),
    h(
      'div',
      { class: 'row' },
      button(t('wizAutoButton'), () => void enableAutoMode(autoFeedback), 'primary'),
      autoFeedback,
    ),
    button(
      t('wizFinish'),
      () => {
        void saveSettings(chrome.storage.local, { onboardingDone: true }).then(() => {
          location.hash = '#registre';
        });
      },
      'primary',
    ),
  );
}

// --- Réglages -----------------------------------------------------------------------------

const settingsSection = h('section', {
  id: 'reglages',
  class: 'view',
  attrs: { 'aria-labelledby': 'reglages-title' },
});

function checkbox(
  id: string,
  label: string,
  help: string,
  checked: boolean,
  onChange: (value: boolean, input: HTMLInputElement) => void,
): HTMLElement {
  const input = h('input', { id, class: 'switch', attrs: { type: 'checkbox', role: 'switch' } });
  input.checked = checked;
  input.addEventListener('change', () => {
    onChange(input.checked, input);
  });
  return h(
    'div',
    { class: 'setting' },
    h('label', { attrs: { for: id } }, input, ' ', label),
    h('p', { class: 'muted' }, help),
  );
}

async function setAutoMode(enabled: boolean, input: HTMLInputElement): Promise<void> {
  if (enabled) {
    const granted = await chrome.permissions.request({ origins: AUTO_ORIGINS });
    if (!granted) {
      input.checked = false;
      announce(t('setPermissionDenied'));
      return;
    }
    settings = await saveSettings(chrome.storage.local, { autoMode: true });
  } else {
    settings = await saveSettings(chrome.storage.local, { autoMode: false });
    await chrome.permissions.remove({ origins: AUTO_ORIGINS });
  }
  await send({ type: 'sync-auto-mode' });
  announce(t('setSaved'));
}

/** Assistant : active le pop-up automatique (Chrome demande l'accès aux sites). */
async function enableAutoMode(feedback: HTMLElement): Promise<void> {
  const granted = await chrome.permissions.request({ origins: AUTO_ORIGINS });
  if (!granted) {
    feedback.textContent = t('wizPermissionDenied');
    return;
  }
  settings = await saveSettings(chrome.storage.local, { autoMode: true, showBanner: true });
  await send({ type: 'sync-auto-mode' });
  feedback.textContent = t('wizAutoDone');
  announce(feedback.textContent);
}

function aiSettings(): HTMLElement {
  const section = h(
    'fieldset',
    { class: 'ai' },
    h('legend', {}, t('setAiTitle')),
    h('p', { class: 'muted' }, t('setAiHelp')),
  );
  const engines: [EngineId, MessageKey][] = [
    ['rules', 'setAiRules'],
    ['chrome-builtin', 'setAiBuiltin'],
    ['remote', 'setAiRemote'],
  ];
  const details = h('div');
  let chosen: EngineId = settings.ai.engine;
  for (const [engine, key] of engines) {
    const input = h('input', {
      id: `ai-${engine}`,
      attrs: { type: 'radio', name: 'ai-engine', value: engine },
    });
    input.checked = chosen === engine;
    input.addEventListener('change', () => {
      chosen = engine;
      renderAiDetails(details, chosen);
    });
    append(
      section,
      h('div', {}, h('label', { attrs: { for: `ai-${engine}` } }, input, ' ', t(key))),
    );
  }
  append(section, details);
  renderAiDetails(details, chosen);
  return section;
}

function renderAiDetails(container: HTMLElement, engine: EngineId): void {
  clear(container);
  if (engine === 'rules') {
    append(
      container,
      button(t('setAiUseRules'), () => {
        const previous = settings.ai.remote;
        // La clé, stockée sans chiffrement, n'est gardée que tant qu'un service distant est utilisé.
        const kept = previous
          ? { format: previous.format, endpoint: previous.endpoint, model: previous.model }
          : null;
        void saveSettings(chrome.storage.local, { ai: { engine: 'rules', remote: kept } }).then(
          async (next) => {
            settings = next;
            const pattern = previous ? hostPermissionPattern(previous.endpoint) : null;
            if (pattern) await chrome.permissions.remove({ origins: [pattern] });
            announce(t(previous?.apiKey ? 'setAiDisabledKeyErased' : 'setAiDisabled'));
          },
        );
      }),
    );
    return;
  }
  if (engine === 'chrome-builtin') {
    const state = h('p', { attrs: { 'aria-live': 'polite' } }, '…');
    void builtinAvailability(findLanguageModel(globalThis)).then((availability) => {
      state.textContent = t(`aiAvailability_${availability}` as MessageKey);
    });
    append(
      container,
      h('p', { class: 'muted' }, t('setAiBuiltinHelp')),
      state,
      button(t('setAiActivate'), () => {
        void saveSettings(chrome.storage.local, {
          ai: { engine: 'chrome-builtin', remote: settings.ai.remote },
        }).then((next) => {
          settings = next;
          announce(t('setAiActivated'));
        });
      }),
    );
    return;
  }
  const current = settings.ai.remote;
  const preset = h('select', { id: 'ai-preset' });
  for (const known of REMOTE_PRESETS)
    append(preset, h('option', { attrs: { value: known.id } }, known.label));
  append(preset, h('option', { attrs: { value: 'custom' } }, t('setAiCustom')));
  const endpoint = h('input', {
    id: 'ai-endpoint',
    attrs: { type: 'url', value: current?.endpoint ?? REMOTE_PRESETS[0]?.endpoint ?? '' },
  });
  const model = h('input', {
    id: 'ai-model',
    attrs: { type: 'text', value: current?.model ?? REMOTE_PRESETS[0]?.model ?? '' },
  });
  const key = h('input', {
    id: 'ai-key',
    attrs: { type: 'password', autocomplete: 'off', value: current?.apiKey ?? '' },
  });
  const format = h('select', { id: 'ai-format' });
  for (const value of ['chat-completions', 'ollama-chat'] as const) {
    append(
      format,
      h(
        'option',
        { attrs: { value } },
        t(value === 'chat-completions' ? 'setAiFormatChat' : 'setAiFormatOllama'),
      ),
    );
  }
  format.value = current?.format ?? 'chat-completions';
  const knownPreset = REMOTE_PRESETS.find((p) => p.endpoint === endpoint.value);
  preset.value = knownPreset?.id ?? 'custom';
  const policy = h('p');
  const preview = h('pre', { class: 'preview', attrs: { tabindex: '0' } });
  const feedback = h('p', { attrs: { 'aria-live': 'polite' } });
  const config = (): RemoteConfig => {
    const formatValue: RemoteFormat =
      format.value === 'ollama-chat' ? 'ollama-chat' : 'chat-completions';
    const value: RemoteConfig = {
      format: formatValue,
      endpoint: endpoint.value.trim(),
      model: model.value.trim(),
    };
    if (key.value) value.apiKey = key.value;
    return value;
  };
  const refresh = () => {
    clear(policy);
    const selected = REMOTE_PRESETS.find((p) => p.id === preset.value);
    if (selected) append(policy, externalLink(selected.policyUrl, t('aiPreviewPolicy')));
    const sample = t('setAiSample');
    const request = previewRemoteRequest(
      config(),
      buildPrompt({ start: 0, end: sample.length, text: sample }),
    );
    preview.textContent = `POST ${request.url}\n${JSON.stringify(request.headers, null, 2)}\n\n${request.body}`;
  };
  preset.addEventListener('change', () => {
    const selected = REMOTE_PRESETS.find((p) => p.id === preset.value);
    if (selected) {
      endpoint.value = selected.endpoint;
      model.value = selected.model;
      format.value = selected.format;
    }
    refresh();
  });
  for (const input of [endpoint, model, key, format]) input.addEventListener('input', refresh);
  refresh();
  append(
    container,
    h('label', { class: 'field' }, h('span', {}, t('setAiPreset')), preset),
    h('label', { class: 'field' }, h('span', {}, t('setAiEndpoint')), endpoint),
    h('label', { class: 'field' }, h('span', {}, t('setAiFormat')), format),
    h('label', { class: 'field' }, h('span', {}, t('setAiModel')), model),
    h('label', { class: 'field' }, h('span', {}, t('setAiKey')), key),
    h('p', { class: 'warning' }, t('setAiKeyNote')),
    policy,
    h('h4', {}, t('setAiPreview')),
    preview,
    button(
      t('setAiActivate'),
      () => {
        const value = config();
        const pattern = hostPermissionPattern(value.endpoint);
        if (!endpointOrigin(value.endpoint) || !pattern || value.model === '') {
          feedback.textContent = t('setAiInvalidEndpoint');
          return;
        }
        void chrome.permissions.request({ origins: [pattern] }).then(async (granted) => {
          if (!granted) {
            feedback.textContent = t('setPermissionDenied');
            return;
          }
          settings = await saveSettings(chrome.storage.local, {
            ai: { engine: 'remote', remote: value },
          });
          feedback.textContent = t('setAiActivated');
          announce(feedback.textContent);
        });
      },
      'primary',
    ),
    feedback,
  );
}

function renderSettings(): void {
  clear(settingsSection);
  append(
    settingsSection,
    h('h2', { id: 'reglages-title' }, t('tabSettings')),
    checkbox(
      'set-auto',
      t('setAuto'),
      t('setAutoHelp'),
      settings.autoMode,
      (value, input) => void setAutoMode(value, input),
    ),
    checkbox(
      'set-linked',
      t('setLinked'),
      t('setLinkedHelp'),
      settings.readLinkedDocs,
      (value) =>
        void saveSettings(chrome.storage.local, { readLinkedDocs: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    checkbox(
      'set-banner',
      t('setBanner'),
      t('setBannerHelp'),
      settings.showBanner,
      (value) =>
        void saveSettings(chrome.storage.local, { showBanner: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    checkbox(
      'set-hide',
      t('setHide'),
      t('setHideHelp'),
      settings.hideBanners,
      (value) =>
        void saveSettings(chrome.storage.local, { hideBanners: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    checkbox(
      'set-consent',
      t('setConsent'),
      t('setConsentHelp'),
      settings.protectiveConsent,
      (value) =>
        void saveSettings(chrome.storage.local, { protectiveConsent: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    checkbox(
      'set-asym',
      t('setAsym'),
      t('setAsymHelp'),
      settings.flagAsymmetries,
      (value) =>
        void saveSettings(chrome.storage.local, { flagAsymmetries: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    checkbox(
      'set-record',
      t('setRecord'),
      t('setRecordHelp'),
      settings.recordRegistry,
      (value) =>
        void saveSettings(chrome.storage.local, { recordRegistry: value }).then(() => {
          announce(t('setSaved'));
        }),
    ),
    appearanceSettings(),
    aiSettings(),
  );
}

function appearanceSettings(): HTMLElement {
  const save = (patch: Partial<Settings>) =>
    void saveSettings(chrome.storage.local, patch).then((next) => {
      settings = next;
      applyAppearance(document.documentElement, next);
      announce(t('setSaved'));
    });
  return h(
    'fieldset',
    { class: 'appearance' },
    h('legend', {}, t('setAppearance')),
    h(
      'div',
      { class: 'grid' },
      select(
        'set-theme',
        t('setTheme'),
        [
          ['system', t('themeSystem')],
          ['light', t('themeLight')],
          ['dark', t('themeDark')],
        ],
        settings.theme,
        (value) => {
          save({ theme: THEMES.find((theme) => theme === value) ?? 'system' });
        },
      ),
      select(
        'set-motion',
        t('setMotion'),
        [
          ['system', t('motionSystem')],
          ['reduced', t('motionReduced')],
        ],
        settings.motion,
        (value) => {
          save({ motion: MOTIONS.find((motion) => motion === value) ?? 'system' });
        },
      ),
    ),
    h('p', { class: 'muted' }, t('setMotionHelp')),
  );
}

// --- À propos -----------------------------------------------------------------------------

const aboutSection = h('section', {
  id: 'apropos',
  class: 'view',
  attrs: { 'aria-labelledby': 'apropos-title' },
});

function renderAbout(): void {
  clear(aboutSection);
  const manifest = chrome.runtime.getManifest();
  append(
    aboutSection,
    h('h2', { id: 'apropos-title' }, t('tabAbout')),
    h('p', {}, t('aboutVersion', manifest.version, CATALOG_VERSION, RULES.length)),
    h('p', {}, t('aboutPrivacy')),
    h('h3', {}, t('aboutLicenses')),
    h(
      'ul',
      {},
      h(
        'li',
        {},
        t(
          'aboutCookieDb',
          formatNumber(COOKIE_DB_INFO.names),
          formatNumber(COOKIE_DB_INFO.patterns),
          COOKIE_DB_INFO.commit.slice(0, 7),
        ),
        ' ',
        externalLink(COOKIE_DB_INFO.source, 'Open Cookie Database'),
        ' — ',
        h(
          'a',
          { attrs: { href: 'licenses/open-cookie-database-LICENSE.txt', target: '_blank' } },
          COOKIE_DB_INFO.license,
        ),
      ),
      h(
        'li',
        {},
        t('aboutPdfjs'),
        ' — ',
        h(
          'a',
          { attrs: { href: 'licenses/pdfjs-dist-LICENSE.txt', target: '_blank' } },
          'Apache-2.0',
        ),
      ),
    ),
  );
}

// --- Navigation ---------------------------------------------------------------------------

const VIEWS: [string, MessageKey, HTMLElement][] = [
  ['registre', 'tabRegistry', registrySection],
  ['bienvenue', 'tabWizard', wizardSection],
  ['reglages', 'tabSettings', settingsSection],
  ['apropos', 'tabAbout', aboutSection],
];

function showView(): void {
  const wanted =
    location.hash.replace('#', '') || (settings.onboardingDone ? 'registre' : 'bienvenue');
  const active = VIEWS.find(([id]) => id === wanted) ?? VIEWS[0];
  for (const [id, , section] of VIEWS) {
    section.hidden = id !== active?.[0];
    const tab = document.getElementById(`tab-${id}`);
    tab?.setAttribute('aria-current', id === active?.[0] ? 'page' : 'false');
  }
}

async function start(): Promise<void> {
  document.documentElement.lang = uiLanguage();
  document.title = t('dashTitle');
  settings = await loadSettings(chrome.storage.local);
  applyAppearance(document.documentElement, settings);
  const nav = requireElement('nav');
  for (const [id, key] of VIEWS) {
    append(nav, h('a', { id: `tab-${id}`, attrs: { href: `#${id}` } }, t(key)));
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n as MessageKey);
  }
  append(main, registrySection, wizardSection, settingsSection, aboutSection);
  await renderRegistry();
  renderWizard();
  renderSettings();
  renderAbout();
  showView();
  window.addEventListener('hashchange', showView);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (SETTINGS_KEY in changes) {
      settings = parseSettings(changes[SETTINGS_KEY].newValue);
      applyAppearance(document.documentElement, settings);
    }
    if ('registry' in changes) void renderRegistry();
  });
}

void start();
