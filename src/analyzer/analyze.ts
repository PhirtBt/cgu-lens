/**
 * Moteur d'analyse par règles locales. Aucune donnée ne quitte la machine.
 *
 * Garanties :
 * - chaque `Finding.quote` vaut exactement `doc.text.slice(start, end)` ;
 * - aucun point n'est produit sur un texte illisible ou dans une langue non prise en charge ;
 * - un point vert n'est produit que si le texte l'énonce explicitement.
 */
import type {
  AnalysisErrorCode,
  AnalysisResult,
  AnalysisStats,
  DocLanguage,
  Finding,
  Severity,
  SourceDocument,
} from '../shared/types';
import { rx } from './regex';
import {
  CATALOG_VERSION,
  RULES,
  RULES_BY_ID,
  USER_PROHIBITION,
  type PatternSet,
  type Rule,
} from './rules';
import {
  buildDocument,
  checkReadability,
  countWords,
  detectLanguage,
  joinWrappedLines,
  readingMinutes,
  splitSentences,
  type JoinedSentence,
  type Span,
} from './text';

/** Longueur maximale d'une citation : au-delà, on cite la portion de phrase autour du motif. */
export const MAX_QUOTE_LENGTH = 320;
/** Nombre maximal de passages conservés par règle (les statistiques restent exactes). */
export const MAX_PASSAGES_PER_RULE = 20;

export interface AnalyzeOptions {
  onProgress?: (done: number, total: number) => void;
  /** Force la langue (tests) ; sinon détection automatique. */
  language?: 'fr' | 'en';
}

interface Anchor {
  /** Position de l'ancre relative au début de la phrase. */
  index: number;
  length: number;
}

const NEGATION_EN = rx(
  "\\b(?:not|never|no|neither|nor|without|cannot|can't|won't|don't|doesn't|didn't|isn't|aren't|shan't|wouldn't|shouldn't|none)\\b",
);
const NEGATION_FR_STRONG = rx('\\b(?:jamais|aucune?|sans|nullement)\\b');
const NEGATION_FR_NE = rx("\\bne\\b|\\bn['’](?!importe)", 'giu');
const NEGATION_FR_SECOND = rx('\\b(?:pas|jamais|aucune?|plus|point|guère|nullement|ni)\\b');
const CLAUSE_BOUNDARY = rx(
  '[;:]|\\b(?:but|however|whereas|although|mais|cependant|toutefois|néanmoins|tandis que|alors que)\\b',
  'giu',
);
const EXCEPTION = rx(
  "\\b(?:except|unless|other than|apart from|save for|excluding|sauf|excepté|hormis)\\b|à l['’]exception|à moins qu",
);

/** Vrai si l'ancre est niée dans sa proposition (et sans exception qui la rétablit). */
export function isNegated(sentence: string, anchor: Anchor, language: 'fr' | 'en'): boolean {
  const windowStart = clauseStart(sentence, anchor.index);
  const before = sentence.slice(windowStart, anchor.index);
  const anchorEnd = anchor.index + anchor.length;
  let negated: boolean;
  if (language === 'en') {
    negated = NEGATION_EN.test(before);
  } else {
    negated = NEGATION_FR_STRONG.test(before);
    if (!negated) {
      NEGATION_FR_NE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = NEGATION_FR_NE.exec(before)) !== null) {
        // « ne … pas / jamais / aucun » ; « ne … que » (restriction) n'est pas une négation.
        const tail = sentence.slice(windowStart + match.index, anchorEnd + 40);
        if (NEGATION_FR_SECOND.test(tail)) {
          negated = true;
          break;
        }
      }
    }
  }
  if (!negated) return false;
  return !EXCEPTION.test(sentence.slice(anchorEnd));
}

function clauseStart(sentence: string, anchorIndex: number): number {
  let start = Math.max(0, anchorIndex - 80);
  CLAUSE_BOUNDARY.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CLAUSE_BOUNDARY.exec(sentence)) !== null) {
    if (match.index >= anchorIndex) break;
    start = Math.max(start, match.index + match[0].length);
  }
  return start;
}

function matchPatternSet(set: PatternSet, sentence: string): Anchor | null {
  for (const pattern of set.all ?? []) {
    if (!pattern.test(sentence)) return null;
  }
  if (set.none?.some((pattern) => pattern.test(sentence)) === true) return null;
  let best: Anchor | null = null;
  for (const pattern of set.any) {
    const match = pattern.exec(sentence);
    if (match && (best === null || match.index < best.index)) {
      best = { index: match.index, length: match[0].length };
    }
  }
  return best;
}

export function matchRule(rule: Rule, sentence: string, language: 'fr' | 'en'): Anchor | null {
  for (const set of rule.patterns[language]) {
    const anchor = matchPatternSet(set, sentence);
    if (anchor) return anchor;
  }
  return null;
}

/** Portion citée : la phrase entière, ou une fenêtre autour de l'ancre si la phrase est longue. */
export function quoteSpan(
  text: string,
  sentence: { start: number; end: number },
  anchor: Anchor,
): { start: number; end: number } {
  if (sentence.end - sentence.start <= MAX_QUOTE_LENGTH)
    return trimSpan(text, sentence.start, sentence.end);
  const anchorStart = sentence.start + anchor.index;
  const anchorEnd = anchorStart + anchor.length;
  let start = Math.max(sentence.start, anchorStart - 140);
  let end = Math.min(sentence.end, Math.max(anchorEnd + 160, start + MAX_QUOTE_LENGTH - 20));
  // Recale le début après une ponctuation ou une espace (jamais au milieu d'un mot).
  if (start > sentence.start) {
    const head = text.slice(start, anchorStart);
    const punct = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '));
    if (punct >= 0) start += punct + 2;
    else {
      const space = head.indexOf(' ');
      if (space >= 0) start += space + 1;
    }
  }
  if (end < sentence.end) {
    const tail = text.slice(anchorEnd, end);
    const punct = Math.max(tail.lastIndexOf(','), tail.lastIndexOf(';'));
    if (punct >= 0 && punct > 30) end = anchorEnd + punct;
    else {
      const space = tail.lastIndexOf(' ');
      if (space >= 0) end = anchorEnd + space;
    }
  }
  return trimSpan(text, start, end);
}

function trimSpan(text: string, start: number, end: number): { start: number; end: number } {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text.charAt(s))) s++;
  while (e > s && /\s/.test(text.charAt(e - 1))) e--;
  return { start: s, end: e };
}

function emptyCounts(): Record<Severity, number> {
  return { red: 0, orange: 0, green: 0 };
}

export function computeStats(doc: SourceDocument, findings: readonly Finding[]): AnalysisStats {
  const words = countWords(doc.text);
  const totalWords =
    doc.truncated && doc.text.length > 0
      ? Math.round(words * (doc.originalLength / doc.text.length))
      : words;
  const points = emptyCounts();
  const passages = emptyCounts();
  const seen = new Set<string>();
  for (const finding of findings) {
    passages[finding.severity]++;
    if (!seen.has(finding.ruleId)) {
      seen.add(finding.ruleId);
      points[finding.severity]++;
    }
  }
  return {
    characters: doc.originalLength,
    words: totalWords,
    readingMinutes: readingMinutes(totalWords),
    points,
    passages,
    coverage: doc.originalLength === 0 ? 0 : Math.min(1, doc.text.length / doc.originalLength),
    analyzedCharacters: doc.text.length,
  };
}

/** Morceau (bloc) de la phrase qui contient la position absolue `position`. */
function partAt(sentence: JoinedSentence, position: number): Span {
  let found = sentence.parts[0] ?? { start: sentence.start, end: sentence.end, blockIndex: 0 };
  for (const part of sentence.parts) {
    if (part.start <= position) found = part;
  }
  return found;
}

function makeFinding(
  doc: SourceDocument,
  rule: Rule,
  sentence: JoinedSentence,
  anchor: Anchor,
  fromNegation: boolean,
): Finding {
  // La citation reste dans le bloc de l'ancre : elle se retrouve telle quelle dans la page.
  const absolute = sentence.start + anchor.index;
  const span = partAt(sentence, absolute);
  const local: Anchor = {
    index: absolute - span.start,
    length: Math.max(1, Math.min(anchor.length, span.end - absolute)),
  };
  const quote = quoteSpan(doc.text, span, local);
  const block = doc.blocks[span.blockIndex];
  const finding: Finding = {
    ruleId: rule.id,
    severity: rule.severity,
    label: rule.label,
    explanation: rule.explanation,
    quote: doc.text.slice(quote.start, quote.end),
    start: quote.start,
    end: quote.end,
    origin: 'rules',
  };
  if (quote.start !== sentence.start || quote.end !== sentence.end) {
    finding.contextStart = sentence.start;
    finding.contextEnd = sentence.end;
  }
  if (fromNegation) finding.fromNegation = true;
  if (block?.page !== undefined) finding.page = block.page;
  if (block?.frameId !== undefined) finding.frameId = block.frameId;
  if (block?.heading !== undefined) finding.heading = block.heading;
  return finding;
}

/**
 * Phrase suivante, dans le même bloc ou au début du bloc qui suit (les contre-signaux comme
 * « nous vous préviendrons » figurent souvent juste après la clause).
 */
function nextSentenceText(
  doc: SourceDocument,
  sentences: readonly JoinedSentence[],
  index: number,
): string {
  const lastPart = sentences[index]?.parts.at(-1);
  const nextPart = sentences[index + 1]?.parts[0];
  const next = sentences[index + 1];
  if (!lastPart || !nextPart || !next) return '';
  if (
    nextPart.blockIndex !== lastPart.blockIndex &&
    nextPart.blockIndex !== lastPart.blockIndex + 1
  ) {
    return '';
  }
  return doc.text.slice(next.start, next.end);
}

/** Sauts de ligne (phrase recollée sur plusieurs blocs) lus comme des espaces, à longueur égale. */
function asLine(text: string): string {
  return text.replace(/\n/g, ' ');
}

function joined(span: Span | JoinedSentence): JoinedSentence {
  return 'parts' in span ? span : { start: span.start, end: span.end, parts: [span] };
}

/** Analyse une phrase ; renvoie les points trouvés (avant plafonnement par règle). */
export function analyzeSentence(
  doc: SourceDocument,
  span: Span | JoinedSentence,
  nextSentence: string,
  language: 'fr' | 'en',
): Finding[] {
  const whole = joined(span);
  const sentence = asLine(doc.text.slice(whole.start, whole.end));
  const context = `${sentence} ${asLine(nextSentence)}`;
  const found = new Map<string, Finding>();
  const userProhibition = USER_PROHIBITION[language].test(sentence);

  for (const rule of RULES) {
    if (userProhibition && rule.skipOnUserProhibition === true) continue;
    const anchor = matchRule(rule, sentence, language);
    if (!anchor) continue;
    if (rule.counterSignals?.[language].some((pattern) => pattern.test(context))) continue;
    if (rule.negation === 'negatable' && isNegated(sentence, anchor, language)) {
      if (rule.negatedGreenRuleId !== undefined) {
        const green = RULES_BY_ID.get(rule.negatedGreenRuleId);
        if (green && !found.has(green.id)) {
          found.set(green.id, makeFinding(doc, green, whole, anchor, true));
        }
      }
      continue;
    }
    // Un point vert direct remplace un point vert déduit d'une négation sur la même phrase.
    found.set(rule.id, makeFinding(doc, rule, whole, anchor, false));
  }

  for (const id of [...found.keys()]) {
    const rule = RULES_BY_ID.get(id);
    if (rule?.suppressedBy?.some((other) => found.has(other))) found.delete(id);
  }
  return [...found.values()];
}

function failure(
  doc: SourceDocument,
  language: DocLanguage,
  error: AnalysisErrorCode,
  warnings: AnalysisErrorCode[],
): AnalysisResult {
  return {
    ok: false,
    catalogVersion: CATALOG_VERSION,
    language,
    findings: [],
    stats: computeStats(doc, []),
    error,
    warnings,
  };
}

/** Titre ramené à une forme comparable : casse, espaces et ponctuation finale ignorés. */
function headingKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.:;]+$/u, '')
    .trim();
}

/**
 * Vrai si la phrase n'est pas une clause : un titre, ou une entrée de sommaire qui répète mot
 * pour mot un titre du même document (tableau récapitulatif des CGU GitHub, liste de liens vers
 * les sections). Elle reste le contexte des phrases qui la suivent.
 */
function isHeadingLike(
  doc: SourceDocument,
  sentence: JoinedSentence,
  headings: ReadonlySet<string>,
): boolean {
  const first = sentence.parts[0];
  const block = first ? doc.blocks[first.blockIndex] : undefined;
  if (!first || !block) return false;
  if (block.isHeading === true) return true;
  if (sentence.parts.length !== 1 || first.start !== block.start || first.end !== block.end) {
    return false;
  }
  return headings.has(headingKey(doc.text.slice(block.start, block.end)));
}

export function analyzeDocument(doc: SourceDocument, options: AnalyzeOptions = {}): AnalysisResult {
  const warnings: AnalysisErrorCode[] = doc.truncated ? ['too-long'] : [];
  const readability = checkReadability(doc.text);
  if (!readability.readable) return failure(doc, 'other', 'unreadable-text', warnings);

  const language: DocLanguage = options.language ?? detectLanguage(doc.text).language;
  if (language === 'other') return failure(doc, language, 'unsupported-language', warnings);

  const sentences = joinWrappedLines(doc, splitSentences(doc));
  const perRule = new Map<string, number>();
  const findings: Finding[] = [];
  const total = sentences.length;

  const headings = new Set(
    doc.blocks
      .filter((block) => block.isHeading === true)
      .map((block) => headingKey(doc.text.slice(block.start, block.end))),
  );

  sentences.forEach((sentence, index) => {
    // Un titre n'est pas une clause (« J. AI Features, Training, and Your Data ») : rien n'y est
    // relevé, mais il reste le contexte (`heading`) des phrases qui le suivent.
    if (isHeadingLike(doc, sentence, headings)) return;
    const nextText = nextSentenceText(doc, sentences, index);
    for (const finding of analyzeSentence(doc, sentence, nextText, language)) {
      const count = perRule.get(finding.ruleId) ?? 0;
      if (count < MAX_PASSAGES_PER_RULE) findings.push(finding);
      perRule.set(finding.ruleId, count + 1);
    }
    if (options.onProgress && (index % 200 === 0 || index === total - 1)) {
      options.onProgress(index + 1, total);
    }
  });

  const stats = computeStats(doc, findings);
  // Les statistiques de passages reflètent le total réel, même au-delà du plafond affiché.
  for (const [ruleId, count] of perRule) {
    const rule = RULES_BY_ID.get(ruleId);
    if (rule && count > MAX_PASSAGES_PER_RULE) {
      stats.passages[rule.severity] += count - MAX_PASSAGES_PER_RULE;
    }
  }
  return { ok: true, catalogVersion: CATALOG_VERSION, language, findings, stats, warnings };
}

/**
 * Analyse un court extrait sans contrôle de lisibilité (évaluation, tests unitaires).
 * Les positions renvoyées se rapportent à `text` normalisé.
 */
export function analyzeExcerpt(text: string, language: 'fr' | 'en'): Finding[] {
  const doc = buildDocument([{ text }], { url: 'about:blank', title: '', kind: 'text' });
  const sentences = joinWrappedLines(doc, splitSentences(doc));
  const findings: Finding[] = [];
  sentences.forEach((sentence, index) => {
    findings.push(
      ...analyzeSentence(doc, sentence, nextSentenceText(doc, sentences, index), language),
    );
  });
  return findings;
}
