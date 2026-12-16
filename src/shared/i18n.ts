/**
 * Traductions : chrome.i18n (langue de l'interface de Chrome, français par défaut) avec repli
 * sur les messages français intégrés (tests, contextes sans chrome.i18n).
 * Les paramètres s'écrivent {0}, {1}… dans les messages (jamais de « $ », réservé par Chrome).
 */
import fr from '../_locales/fr/messages.json';

export type MessageKey = keyof typeof fr;

interface I18nLike {
  getMessage(name: string): string;
}

function chromeI18n(): I18nLike | null {
  const scope = globalThis as { chrome?: { i18n?: I18nLike } };
  return scope.chrome?.i18n ?? null;
}

function chromeMessage(key: string): string {
  try {
    return chromeI18n()?.getMessage(key) ?? '';
  } catch {
    return '';
  }
}

export function t(key: MessageKey, ...substitutions: (string | number)[]): string {
  const raw = chromeMessage(key) || fr[key].message;
  return raw.replace(/\{(\d)\}/g, (token, index: string) => {
    const value = substitutions[Number(index)];
    return value === undefined ? token : String(value);
  });
}

/** Langue de l'interface, déduite des messages chargés par Chrome. */
export function uiLanguage(): 'fr' | 'en' {
  return t('lang') === 'en' ? 'en' : 'fr';
}

/** Formatage des nombres dans la langue de l'interface. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat(uiLanguage() === 'en' ? 'en-GB' : 'fr-FR').format(value);
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(uiLanguage() === 'en' ? 'en-GB' : 'fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
