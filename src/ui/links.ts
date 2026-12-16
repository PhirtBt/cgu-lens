/**
 * Liens vers un passage : fragment de texte (`#:~:text=`) pour une page web, `#page=N` pour un
 * PDF ouvert dans la visionneuse de Chrome. Seules les adresses http(s) et file sont acceptées.
 */

/** Encodage d'un terme de fragment de texte : « - », « , » et « & » ont un sens réservé. */
export function encodeFragmentTerm(term: string): string {
  return encodeURIComponent(term).replace(/-/g, '%2D').replace(/,/g, '%2C').replace(/&/g, '%26');
}

function baseUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) return null;
  parsed.hash = '';
  return parsed.href;
}

const WORDS_AT_EDGES = 5;
const SHORT_QUOTE = 80;

/**
 * Adresse qui ouvre la page sur la citation. Une citation longue est désignée par ses premiers
 * et ses derniers mots (`text=début,fin`), comme le prévoit la syntaxe des fragments de texte.
 */
export function textFragmentUrl(url: string, quote: string): string | null {
  const base = baseUrl(url);
  const text = quote.replace(/\s+/g, ' ').trim();
  if (!base || text.length === 0) return null;
  if (text.length <= SHORT_QUOTE) return `${base}#:~:text=${encodeFragmentTerm(text)}`;
  const words = text.split(' ');
  if (words.length <= WORDS_AT_EDGES * 2) return `${base}#:~:text=${encodeFragmentTerm(text)}`;
  const start = words.slice(0, WORDS_AT_EDGES).join(' ');
  const end = words.slice(-WORDS_AT_EDGES).join(' ');
  return `${base}#:~:text=${encodeFragmentTerm(start)},${encodeFragmentTerm(end)}`;
}

export function pdfPageUrl(url: string, page: number): string | null {
  const base = baseUrl(url);
  if (!base || !Number.isInteger(page) || page < 1) return null;
  return `${base}#page=${page}`;
}
