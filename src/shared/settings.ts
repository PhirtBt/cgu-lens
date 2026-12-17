/**
 * Réglages de l'extension, stockés dans chrome.storage.local. Toute valeur illisible retombe
 * sur la valeur par défaut. Les valeurs par défaut sont discrètes : la seule requête réseau
 * possible par défaut est la lecture des documents liés sur le site déjà ouvert.
 */
import type { EngineId } from '../llm/engine';
import type { RemoteConfig, RemoteFormat } from '../llm/remote';

export interface Settings {
  /** Mode automatique : détection sur chaque page (autorisation d'accès aux sites requise). */
  autoMode: boolean;
  /**
   * Pop-up automatique dans la page quand un bandeau de cookies ou un document juridique est
   * détecté (mode automatique), une fois par site et par session.
   */
  showBanner: boolean;
  /**
   * Masque les bandeaux de cookies à l'affichage dès leur détection (mode automatique), sans
   * rien cliquer ni accepter. Désactivé par défaut.
   */
  hideBanners: boolean;
  /** Décoche les finalités non essentielles des bandeaux de consentement. */
  protectiveConsent: boolean;
  /** Signale les asymétries trompeuses des bandeaux (refus absent, caché, plus petit). */
  flagAsymmetries: boolean;
  /** Enregistre les autorisations relevées dans le registre local. */
  recordRegistry: boolean;
  /**
   * Lit aussi les documents juridiques liés depuis la page (politique de confidentialité,
   * politique cookies, CGU), sur le même site uniquement : une requête par document, au plus 3.
   */
  readLinkedDocs: boolean;
  ai: { engine: EngineId; remote: RemoteConfig | null };
  onboardingDone: boolean;
  /** Thème de l'interface : celui du système, clair ou sombre. */
  theme: Theme;
  /** Animations : selon la préférence du système, ou toujours réduites. */
  motion: Motion;
}

export type Theme = 'system' | 'light' | 'dark';
export type Motion = 'system' | 'reduced';
export const THEMES: readonly Theme[] = ['system', 'light', 'dark'];
export const MOTIONS: readonly Motion[] = ['system', 'reduced'];

export const SETTINGS_KEY = 'settings';

export const DEFAULT_SETTINGS: Settings = {
  autoMode: false,
  showBanner: true,
  hideBanners: false,
  protectiveConsent: true,
  flagAsymmetries: true,
  recordRegistry: true,
  readLinkedDocs: true,
  ai: { engine: 'rules', remote: null },
  onboardingDone: false,
  theme: 'dark',
  motion: 'system',
};

const ENGINES: readonly EngineId[] = ['rules', 'chrome-builtin', 'remote'];
const FORMATS: readonly RemoteFormat[] = ['chat-completions', 'ollama-chat'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function parseRemote(value: unknown): RemoteConfig | null {
  if (!isRecord(value)) return null;
  const { format, endpoint, model, apiKey } = value;
  const knownFormat = FORMATS.find((known) => known === format);
  if (!knownFormat || typeof endpoint !== 'string' || typeof model !== 'string') return null;
  const config: RemoteConfig = { format: knownFormat, endpoint, model };
  if (typeof apiKey === 'string' && apiKey.length > 0) config.apiKey = apiKey;
  return config;
}

export function parseSettings(raw: unknown): Settings {
  const value = isRecord(raw) ? raw : {};
  const ai = isRecord(value.ai) ? value.ai : {};
  const engine = ENGINES.find((known) => known === ai.engine) ?? 'rules';
  const remote = parseRemote(ai.remote);
  return {
    autoMode: bool(value.autoMode, DEFAULT_SETTINGS.autoMode),
    showBanner: bool(value.showBanner, DEFAULT_SETTINGS.showBanner),
    hideBanners: bool(value.hideBanners, DEFAULT_SETTINGS.hideBanners),
    protectiveConsent: bool(value.protectiveConsent, DEFAULT_SETTINGS.protectiveConsent),
    flagAsymmetries: bool(value.flagAsymmetries, DEFAULT_SETTINGS.flagAsymmetries),
    recordRegistry: bool(value.recordRegistry, DEFAULT_SETTINGS.recordRegistry),
    readLinkedDocs: bool(value.readLinkedDocs, DEFAULT_SETTINGS.readLinkedDocs),
    // Un moteur distant sans configuration valide retombe sur les règles locales.
    ai: { engine: engine === 'remote' && !remote ? 'rules' : engine, remote },
    onboardingDone: bool(value.onboardingDone, DEFAULT_SETTINGS.onboardingDone),
    theme: THEMES.find((known) => known === value.theme) ?? DEFAULT_SETTINGS.theme,
    motion: MOTIONS.find((known) => known === value.motion) ?? DEFAULT_SETTINGS.motion,
  };
}

export interface SettingsArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export async function loadSettings(area: SettingsArea): Promise<Settings> {
  const stored = await area.get(SETTINGS_KEY);
  return parseSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(
  area: SettingsArea,
  patch: Partial<Settings>,
): Promise<Settings> {
  const next = parseSettings({ ...(await loadSettings(area)), ...patch });
  await area.set({ [SETTINGS_KEY]: next });
  return next;
}
