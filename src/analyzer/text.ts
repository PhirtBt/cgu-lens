/**
 * Outils de texte : normalisation, construction du document analysé, découpage en phrases,
 * comptage des mots, détection de langue et contrôle de lisibilité.
 *
 * Toutes les positions (start/end) se rapportent au texte normalisé `SourceDocument.text` :
 * c'est la garantie que chaque citation affichée en est une sous-chaîne exacte.
 */
import type { DocKind, DocLanguage, SourceDocument, TextBlock } from '../shared/types';

/** Limite documentée de l'analyse (≈ 60 000 mots). Au-delà, l'analyse est partielle. */
export const MAX_ANALYZED_CHARS = 400_000;

/** Vitesse de lecture retenue pour un texte juridique (hypothèse documentée dans docs/RULES.md). */
export const READING_WORDS_PER_MINUTE = 200;

export interface RawBlock {
  text: string;
  heading?: string;
  page?: number;
  frameId?: number;
  isHeading?: boolean;
}

/** Espaces insécables, tabulations et sauts de ligne deviennent une seule espace. */
export function normalizeWhitespace(input: string): string {
  return input
    .replace(/[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\t\r\n\f\v]+/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export interface BuildOptions {
  url: string;
  title: string;
  kind: DocKind;
  maxChars?: number;
  pageCount?: number;
}

/**
 * Assemble les blocs extraits (DOM ou PDF) en un document unique : chaque bloc est normalisé
 * puis séparé du suivant par un saut de ligne. Le texte est tronqué proprement (fin de bloc)
 * au-delà de `maxChars`.
 */
export function buildDocument(
  rawBlocks: readonly RawBlock[],
  options: BuildOptions,
): SourceDocument {
  const maxChars = options.maxChars ?? MAX_ANALYZED_CHARS;
  const blocks: TextBlock[] = [];
  const parts: string[] = [];
  let offset = 0;
  let originalLength = 0;
  let truncated = false;
  let pagesRead = 0;

  for (const raw of rawBlocks) {
    const text = normalizeWhitespace(raw.text);
    if (text.length === 0) continue;
    originalLength += text.length + (originalLength > 0 ? 1 : 0);
    if (truncated) continue;
    const separator = parts.length > 0 ? 1 : 0;
    if (offset + separator + text.length > maxChars) {
      truncated = true;
      continue;
    }
    offset += separator;
    const block: TextBlock = { start: offset, end: offset + text.length };
    if (raw.heading !== undefined) block.heading = normalizeWhitespace(raw.heading);
    if (raw.page !== undefined) {
      block.page = raw.page;
      pagesRead = Math.max(pagesRead, raw.page);
    }
    if (raw.frameId !== undefined) block.frameId = raw.frameId;
    if (raw.isHeading === true) block.isHeading = true;
    blocks.push(block);
    parts.push(text);
    offset += text.length;
  }

  const doc: SourceDocument = {
    url: options.url,
    title: normalizeWhitespace(options.title),
    kind: options.kind,
    text: parts.join('\n'),
    blocks,
    originalLength,
    truncated,
  };
  if (options.pageCount !== undefined) {
    doc.pageCount = options.pageCount;
    doc.pagesRead = pagesRead;
  }
  return doc;
}

export interface Span {
  start: number;
  end: number;
  /** Index du bloc d'origine dans `SourceDocument.blocks`. */
  blockIndex: number;
}

/**
 * Phrase lue d'un seul tenant, éventuellement recollée sur plusieurs blocs ; `parts` garde ses
 * morceaux, un par bloc, pour que chaque citation reste dans un seul bloc (texte de la page).
 */
export interface JoinedSentence {
  start: number;
  end: number;
  parts: readonly Span[];
}

/** Abréviations après lesquelles un point ne termine pas la phrase. */
const ABBREVIATIONS = new Set([
  'e.g',
  'i.e',
  'etc',
  'inc',
  'ltd',
  'llc',
  'co',
  'corp',
  'u.s',
  'u.k',
  'no',
  'nos',
  'art',
  'arts',
  'cf',
  'p',
  'pp',
  'vs',
  'm',
  'mme',
  'mr',
  'mrs',
  'ms',
  'dr',
  'st',
  'sect',
  'al',
  'ex',
  'n°',
  'min',
  'max',
  'approx',
  'env',
  'incl',
  'sas',
  'sa',
  'sarl',
]);

/** Fin de phrase : ponctuation forte suivie d'une espace puis d'une majuscule, chiffre ou guillemet. */
/**
 * Fin de phrase : ponctuation, espaces, puis une majuscule ou un chiffre, ou bien une énumération
 * en minuscule (« b. », « (c) », « iv) ») suivie d'une majuscule : « …those assets. b. Provider may… »
 * fait deux phrases.
 */
const SENTENCE_END =
  /([.!?;])(\s+)(?=[«"“'‘([]?\s?[\p{Lu}\p{N}]|\(?(?:[a-z]|[ivx]{1,4})[.)]\s+[\p{Lu}])/gu;

function isAbbreviation(text: string, dotIndex: number): boolean {
  let i = dotIndex - 1;
  while (i >= 0 && /[\p{L}.°]/u.test(text.charAt(i))) i--;
  const token = text.slice(i + 1, dotIndex).toLowerCase();
  if (token.length === 0) return false;
  if (ABBREVIATIONS.has(token)) return true;
  // Initiale isolée (« J. Dupont ») ou sigle pointé (« U.S.A »).
  return /^\p{L}$/u.test(token) || /^(\p{L}\.)+\p{L}$/u.test(token);
}

/** Découpe chaque bloc en phrases ; un bloc n'est jamais fusionné avec le suivant. */
export function splitSentences(doc: SourceDocument): Span[] {
  const spans: Span[] = [];
  doc.blocks.forEach((block, blockIndex) => {
    const blockText = doc.text.slice(block.start, block.end);
    let sentenceStart = 0;
    SENTENCE_END.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SENTENCE_END.exec(blockText)) !== null) {
      const punct = match[1] ?? '';
      const punctIndex = match.index;
      if (punct === '.' && isAbbreviation(blockText, punctIndex)) continue;
      const end = punctIndex + punct.length;
      pushSpan(spans, block.start + sentenceStart, block.start + end, blockIndex, doc.text);
      sentenceStart = end + (match[2]?.length ?? 0);
    }
    pushSpan(spans, block.start + sentenceStart, block.end, blockIndex, doc.text);
  });
  return spans;
}

/** Longueur maximale d'une phrase recollée sur plusieurs blocs. */
const MAX_JOINED_SENTENCE = 2_000;
/** Fin de bloc qui clôt une phrase (« modification(s) » ne clôt rien : la parenthèse non plus). */
const CLOSED_END = /[.!?;:…»"”]$/u;

/**
 * Texte à retours à la ligne forcés (PDF converti, Markdown archivé) : une phrase coupée en fin
 * de bloc, sans ponctuation finale, et reprise par une minuscule au bloc suivant est lue d'un seul
 * tenant. Un titre court (« Titre sans point ») n'est jamais recollé, ni un bloc marqué comme titre.
 */
export function joinWrappedLines(doc: SourceDocument, spans: readonly Span[]): JoinedSentence[] {
  const joined: { start: number; end: number; parts: Span[] }[] = [];
  for (const span of spans) {
    const last = joined.at(-1);
    if (last && continuesOnNextBlock(doc, last, span)) {
      last.end = span.end;
      last.parts.push(span);
      continue;
    }
    joined.push({ start: span.start, end: span.end, parts: [span] });
  }
  return joined;
}

function continuesOnNextBlock(
  doc: SourceDocument,
  previous: { start: number; end: number; parts: readonly Span[] },
  next: Span,
): boolean {
  const tailPart = previous.parts.at(-1);
  if (!tailPart) return false;
  const previousBlock = doc.blocks[tailPart.blockIndex];
  const nextBlock = doc.blocks[next.blockIndex];
  if (!previousBlock || !nextBlock || next.blockIndex !== tailPart.blockIndex + 1) return false;
  if (previousBlock.isHeading === true || nextBlock.isHeading === true) return false;
  // La phrase précédente termine son bloc, la suivante ouvre le sien.
  if (tailPart.end !== previousBlock.end || next.start !== nextBlock.start) return false;
  if (next.end - previous.start > MAX_JOINED_SENTENCE) return false;
  const tail = doc.text.slice(tailPart.start, tailPart.end);
  if (CLOSED_END.test(tail)) return false;
  if (!/^\p{Ll}/u.test(doc.text.slice(next.start, next.start + 1))) return false;
  // Un bloc court et seul, sans virgule finale, est un titre : « Titre sans point ».
  const titleLike =
    previous.parts.length === 1 &&
    tailPart.start === previousBlock.start &&
    !tail.endsWith(',') &&
    countWords(tail) < 6;
  return !titleLike;
}

function pushSpan(spans: Span[], start: number, end: number, blockIndex: number, text: string) {
  let s = start;
  let e = end;
  while (s < e && text.charAt(s) === ' ') s++;
  while (e > s && text.charAt(e - 1) === ' ') e--;
  if (e > s) spans.push({ start: s, end: e, blockIndex });
}

/** Nombre de mots (suites contenant au moins une lettre ou un chiffre). */
export function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) count++;
  }
  return count;
}

export function readingMinutes(words: number): number {
  if (words === 0) return 0;
  return Math.max(1, Math.ceil(words / READING_WORDS_PER_MINUTE));
}

/** Mots outils discriminants (aucun mot commun aux deux listes ni à l'espagnol courant). */
const FR_MARKERS = new Set([
  'les',
  'des',
  'du',
  'et',
  'vous',
  'nous',
  'est',
  'pour',
  'une',
  'avec',
  'pas',
  'ces',
  'votre',
  'vos',
  'sont',
  'dans',
  'aux',
  'qui',
  'sur',
  'au',
  'cette',
  'être',
  'leur',
  'ou',
  'notre',
  'nos',
]);
const EN_MARKERS = new Set([
  'the',
  'and',
  'you',
  'we',
  'of',
  'to',
  'is',
  'for',
  'that',
  'with',
  'your',
  'our',
  'this',
  'are',
  'be',
  'by',
  'or',
  'any',
  'will',
  'may',
  'not',
  'it',
  'us',
  'from',
  'which',
]);

export interface LanguageGuess {
  language: DocLanguage;
  fr: number;
  en: number;
  tokens: number;
}

/**
 * Détection FR/EN par fréquence de mots outils sur un échantillon. En dessous des seuils,
 * la langue est « other » (non prise en charge).
 */
export function detectLanguage(text: string, sampleSize = 20_000): LanguageGuess {
  const sample = text.slice(0, sampleSize).toLowerCase();
  const tokens = sample.match(/[\p{L}’']+/gu) ?? [];
  let fr = 0;
  let en = 0;
  for (const raw of tokens) {
    const token = raw.replace(/^[’']+|[’']+$/g, '');
    if (FR_MARKERS.has(token)) fr++;
    if (EN_MARKERS.has(token)) en++;
  }
  const total = tokens.length;
  if (total < 20) return { language: 'other', fr, en, tokens: total };
  const frRatio = fr / total;
  const enRatio = en / total;
  const best = Math.max(frRatio, enRatio);
  if (best < 0.08) return { language: 'other', fr: frRatio, en: enRatio, tokens: total };
  return { language: frRatio >= enRatio ? 'fr' : 'en', fr: frRatio, en: enRatio, tokens: total };
}

export interface ReadabilityReport {
  readable: boolean;
  reason?: 'too-short' | 'not-letters' | 'replacement-chars' | 'garbled' | 'mojibake';
}

/** Refuse les textes trop courts, binaires, cassés par l'encodage ou sans mots réels. */
export function checkReadability(text: string): ReadabilityReport {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 200) return { readable: false, reason: 'too-short' };
  const letters = (compact.match(/\p{L}/gu) ?? []).length;
  if (letters / compact.length < 0.6) return { readable: false, reason: 'not-letters' };
  const replacement = (compact.match(/�/g) ?? []).length;
  if (replacement / compact.length > 0.005) return { readable: false, reason: 'replacement-chars' };
  const tokens = text.split(/\s+/).filter((t) => t.length > 0);
  const wordLike = tokens.filter((t) => /\p{L}{2,}/u.test(t)).length;
  const avgLength = compact.length / Math.max(1, tokens.length);
  if (wordLike / Math.max(1, tokens.length) < 0.5 || avgLength > 25) {
    return { readable: false, reason: 'garbled' };
  }
  const mojibake = (text.match(/Ã[\u0080-¿]|â€/g) ?? []).length;
  if (mojibake / Math.max(1, tokens.length) > 0.01) return { readable: false, reason: 'mojibake' };
  return { readable: true };
}
