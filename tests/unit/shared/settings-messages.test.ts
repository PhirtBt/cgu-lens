/**
 * Réglages (valeurs par défaut les plus discrètes, valeurs illisibles ignorées) et messages entre
 * contextes (tout message reçu est vérifié avant usage).
 */
import { describe, expect, it } from 'vitest';
import { PENDING_KEY, parsePending, parseToBackground } from '../../../src/shared/messages';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  loadSettings,
  parseSettings,
  saveSettings,
  type SettingsArea,
} from '../../../src/shared/settings';

function memoryArea(initial: Record<string, unknown> = {}): SettingsArea & {
  data: Record<string, unknown>;
} {
  const data = { ...initial };
  return {
    data,
    get: (key) => Promise.resolve(key in data ? { [key]: data[key] } : {}),
    set: (items) => {
      Object.assign(data, items);
      return Promise.resolve();
    },
  };
}

describe('réglages', () => {
  it('par défaut : mode à la demande, règles locales, aucune IA', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      autoMode: false,
      ai: { engine: 'rules', remote: null },
      onboardingDone: false,
    });
    for (const raw of [undefined, null, 'texte', 42, [], {}]) {
      expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('thème et animations : système par défaut, valeur inconnue ignorée', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ theme: 'dark', motion: 'system', hideBanners: false });
    expect(parseSettings({ theme: 'dark', motion: 'reduced' })).toMatchObject({
      theme: 'dark',
      motion: 'reduced',
    });
    expect(parseSettings({ theme: 'fuchsia', motion: 'turbo' })).toMatchObject({
      theme: 'dark',
      motion: 'system',
    });
  });

  it('ignore les valeurs mal typées, champ par champ', () => {
    const settings = parseSettings({
      autoMode: 'oui',
      showBanner: false,
      protectiveConsent: 0,
      recordRegistry: false,
      ai: { engine: 'inconnu' },
    });
    expect(settings).toMatchObject({
      autoMode: false,
      showBanner: false,
      protectiveConsent: true,
      recordRegistry: false,
      ai: { engine: 'rules', remote: null },
    });
  });

  it('un service distant sans configuration valide retombe sur les règles locales', () => {
    expect(parseSettings({ ai: { engine: 'remote', remote: null } }).ai.engine).toBe('rules');
    expect(
      parseSettings({
        ai: { engine: 'remote', remote: { format: 'autre', endpoint: 'x', model: 'y' } },
      }).ai.engine,
    ).toBe('rules');
    const valid = parseSettings({
      ai: {
        engine: 'remote',
        remote: {
          format: 'ollama-chat',
          endpoint: 'http://localhost:11434/api/chat',
          model: 'm',
          apiKey: '',
        },
      },
    });
    expect(valid.ai).toEqual({
      engine: 'remote',
      remote: { format: 'ollama-chat', endpoint: 'http://localhost:11434/api/chat', model: 'm' },
    });
  });

  it('enregistre une modification sans perdre les autres réglages', async () => {
    const area = memoryArea({ [SETTINGS_KEY]: { showBanner: false } });
    expect((await loadSettings(area)).showBanner).toBe(false);
    const next = await saveSettings(area, { autoMode: true });
    expect(next).toMatchObject({ autoMode: true, showBanner: false });
    expect(area.data[SETTINGS_KEY]).toEqual(next);
  });
});

describe('messages vers le service worker', () => {
  it('accepte les messages connus et bien formés', () => {
    expect(
      parseToBackground({
        type: 'detected',
        verdict: 'legal-document',
        docType: 'terms',
        consent: false,
      }),
    ).toEqual({
      type: 'detected',
      verdict: 'legal-document',
      docType: 'terms',
      consent: false,
    });
    expect(parseToBackground({ type: 'record', observations: [1, 'x'] })).toEqual({
      type: 'record',
      observations: [1, 'x'],
    });
    expect(parseToBackground({ type: 'registry-remove', ids: ['a', 'b'] })).toEqual({
      type: 'registry-remove',
      ids: ['a', 'b'],
    });
    expect(parseToBackground({ type: 'registry-clear', extra: true })).toEqual({
      type: 'registry-clear',
    });
    expect(parseToBackground({ type: 'open-panel' })).toEqual({ type: 'open-panel' });
    expect(parseToBackground({ type: 'sync-auto-mode' })).toEqual({ type: 'sync-auto-mode' });
  });

  it('refuse les messages inconnus ou mal formés', () => {
    const refused = [
      null,
      'detected',
      { type: 'inconnu' },
      { type: 'detected', verdict: 'peut-être', docType: 'terms', consent: false },
      { type: 'detected', verdict: 'none', docType: 'terms' },
      { type: 'record', observations: 'pas une liste' },
      { type: 'registry-remove', ids: ['a', 3] },
      { type: 'registry-import', text: 3 },
      { type: 'registry-import', text: 'x'.repeat(20_000_001) },
    ];
    for (const value of refused) expect(parseToBackground(value)).toBeNull();
  });

  it('lit la demande d’analyse déposée après un clic', () => {
    expect(PENDING_KEY).toBe('pendingAnalysis');
    expect(parsePending({ tabId: 3, windowId: 1, at: 5 })).toEqual({
      tabId: 3,
      windowId: 1,
      at: 5,
    });
    expect(parsePending({ tabId: '3', windowId: 1, at: 5 })).toBeNull();
    expect(parsePending(undefined)).toBeNull();
  });
});
