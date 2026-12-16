/**
 * Traductions FR/EN : mêmes clés, mêmes paramètres, aucun « $ » (réservé par chrome.i18n), et
 * toutes les clés utilisées par les pages HTML et le manifeste existent.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../../src/_locales/en/messages.json';
import fr from '../../../src/_locales/fr/messages.json';
import { t, uiLanguage } from '../../../src/shared/i18n';

const SRC = join(import.meta.dirname, '..', '..', '..', 'src');
type Messages = Record<string, { message: string; description?: string }>;
const FR: Messages = fr;
const EN: Messages = en;

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{(\d)\}/g)].map((match) => match[1] ?? '').sort();
}

describe('traductions', () => {
  it('ont exactement les mêmes clés en français et en anglais', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(FR).sort());
  });

  it('ont les mêmes paramètres {n} dans chaque langue, et aucun « $ »', () => {
    for (const [key, value] of Object.entries(FR)) {
      const other = EN[key];
      expect(other, key).toBeDefined();
      expect(placeholders(other?.message ?? ''), key).toEqual(placeholders(value.message));
      expect(value.message.includes('$'), key).toBe(false);
      expect(other?.message.includes('$'), key).toBe(false);
      expect(value.message.trim().length, key).toBeGreaterThan(0);
    }
  });

  it('couvrent toutes les clés des pages HTML et du manifeste', () => {
    const used = new Set<string>();
    for (const file of readdirSync(join(SRC, 'ui')).filter((name) => name.endsWith('.html'))) {
      const html = readFileSync(join(SRC, 'ui', file), 'utf8');
      for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) used.add(match[1] ?? '');
    }
    const manifest = readFileSync(join(SRC, 'manifest.json'), 'utf8');
    for (const match of manifest.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(match[1] ?? '');
    expect(used.size).toBeGreaterThan(5);
    for (const key of used) expect(FR[key], key).toBeDefined();
  });

  it('remplace les paramètres, en français hors de Chrome', () => {
    expect(uiLanguage()).toBe('fr');
    expect(t('regCount', 3, 10)).toBe('3 entrée(s) affichée(s) sur 10');
    expect(t('disclaimer')).toBe('Aide à la lecture, pas un avis juridique.');
    expect(EN.disclaimer?.message).toBe('A reading aid, not legal advice.');
  });
});
