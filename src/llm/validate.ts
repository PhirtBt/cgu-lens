/**
 * Garde-fou des réponses d'IA : un point n'est retenu que si sa catégorie existe dans le
 * catalogue et si sa citation est une sous-chaîne exacte du morceau de texte envoyé.
 * La citation affichée est toujours `doc.text.slice(start, end)`, jamais le texte du modèle.
 */
import { RULES_BY_ID } from '../analyzer/rules';
import { normalizeWhitespace } from '../analyzer/text';
import type { Finding, SourceDocument } from '../shared/types';
import type { Chunk } from './prompt';

/** Une citation plus courte ne prouve rien (« vos données »). */
export const MIN_AI_QUOTE_LENGTH = 20;
export const MAX_AI_QUOTE_LENGTH = 600;
export const MAX_AI_EXPLANATION_LENGTH = 400;

export interface AiParse {
  findings: Finding[];
  /** Points rejetés : catégorie inconnue, citation absente, trop courte ou inexacte. */
  rejected: number;
  /** Vrai si la réponse n'est pas un JSON conforme au schéma. */
  invalid: boolean;
}

interface RawPoint {
  category: string;
  explanation: string;
  quote: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toRawPoint(value: unknown): RawPoint | null {
  if (!isRecord(value)) return null;
  const { category, explanation, quote } = value;
  if (typeof category !== 'string' || typeof quote !== 'string') return null;
  return {
    category,
    quote,
    explanation: typeof explanation === 'string' ? explanation : '',
  };
}

/** Retire les espaces et les guillemets qu'un modèle ajoute souvent autour d'une citation. */
function cleanQuote(quote: string): string {
  let text = normalizeWhitespace(quote);
  const pairs: readonly (readonly [string, string])[] = [
    ['"', '"'],
    ['«', '»'],
    ['“', '”'],
    ["'", "'"],
  ];
  for (const [open, close] of pairs) {
    if (text.length > 2 && text.startsWith(open) && text.endsWith(close)) {
      text = normalizeWhitespace(text.slice(open.length, text.length - close.length));
    }
  }
  return text;
}

function blockAt(doc: SourceDocument, index: number) {
  return doc.blocks.find((block) => block.start <= index && index < block.end);
}

/** Lit la réponse brute d'un modèle pour un morceau et ne garde que les points vérifiés. */
export function acceptAiPoints(doc: SourceDocument, chunk: Chunk, raw: string): AiParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { findings: [], rejected: 0, invalid: true };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.points)) {
    return { findings: [], rejected: 0, invalid: true };
  }
  const findings: Finding[] = [];
  let rejected = 0;
  for (const value of parsed.points) {
    const point = toRawPoint(value);
    const rule = point ? RULES_BY_ID.get(point.category) : undefined;
    if (!point || !rule) {
      rejected++;
      continue;
    }
    const quote = cleanQuote(point.quote);
    if (quote.length < MIN_AI_QUOTE_LENGTH || quote.length > MAX_AI_QUOTE_LENGTH) {
      rejected++;
      continue;
    }
    const offset = chunk.text.indexOf(quote);
    const start = chunk.start + offset;
    const end = start + quote.length;
    // Double contrôle : présent dans le morceau ET identique dans le texte complet.
    if (offset < 0 || doc.text.slice(start, end) !== quote) {
      rejected++;
      continue;
    }
    const explanation = normalizeWhitespace(point.explanation).slice(0, MAX_AI_EXPLANATION_LENGTH);
    const finding: Finding = {
      ruleId: rule.id,
      severity: rule.severity,
      label: rule.label,
      explanation: explanation.length > 0 ? explanation : rule.explanation,
      quote: doc.text.slice(start, end),
      start,
      end,
      origin: 'ai',
    };
    const block = blockAt(doc, start);
    if (block?.page !== undefined) finding.page = block.page;
    if (block?.frameId !== undefined) finding.frameId = block.frameId;
    if (block?.heading !== undefined) finding.heading = block.heading;
    findings.push(finding);
  }
  return { findings, rejected, invalid: false };
}

/** Supprime les doublons (même catégorie, même passage) en gardant l'ordre du texte. */
export function dedupeFindings(findings: readonly Finding[]): Finding[] {
  const seen = new Set<string>();
  const unique: Finding[] = [];
  for (const finding of [...findings].sort((a, b) => a.start - b.start)) {
    const key = `${finding.ruleId}|${finding.start}|${finding.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(finding);
  }
  return unique;
}
