/**
 * Boucle commune aux moteurs d'IA : contrôle de lisibilité et de langue, découpage en morceaux,
 * appel du modèle morceau par morceau, vérification des citations, bilan honnête de ce qui a
 * été lu (morceaux, citations rejetées, réponses illisibles).
 */
import { computeStats } from '../analyzer/analyze';
import { CATALOG_VERSION } from '../analyzer/rules';
import { checkReadability, detectLanguage } from '../analyzer/text';
import type {
  AiReport,
  AnalysisErrorCode,
  AnalysisResult,
  DocLanguage,
  Finding,
  SourceDocument,
} from '../shared/types';
import type { EngineOptions } from './engine';
import { buildPrompt, chunkDocument } from './prompt';
import { acceptAiPoints, dedupeFindings } from './validate';

export type AiErrorCode = Extract<
  AnalysisErrorCode,
  'ai-unavailable' | 'ai-permission-missing' | 'ai-failed' | 'ai-invalid-response'
>;

export class AiEngineError extends Error {
  readonly code: AiErrorCode;
  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.name = 'AiEngineError';
    this.code = code;
  }
}

export interface AiRunSpec {
  engine: AiReport['engine'];
  chunkChars: number;
  maxChunks: number;
  /** Envoie le texte complet d'un morceau au modèle et renvoie sa réponse brute. */
  runChunk: (prompt: string, language: 'fr' | 'en', signal?: AbortSignal) => Promise<string>;
}

function failure(
  doc: SourceDocument,
  language: DocLanguage,
  error: AnalysisErrorCode,
  ai?: AiReport,
): AnalysisResult {
  const result: AnalysisResult = {
    ok: false,
    catalogVersion: CATALOG_VERSION,
    language,
    findings: [],
    stats: computeStats(doc, []),
    error,
    warnings: [],
  };
  if (ai) result.ai = ai;
  return result;
}

function errorCode(error: unknown): AiErrorCode {
  return error instanceof AiEngineError ? error.code : 'ai-failed';
}

export async function runAiAnalysis(
  doc: SourceDocument,
  spec: AiRunSpec,
  options: EngineOptions = {},
): Promise<AnalysisResult> {
  if (!checkReadability(doc.text).readable) return failure(doc, 'other', 'unreadable-text');
  const language = detectLanguage(doc.text).language;
  if (language === 'other') return failure(doc, language, 'unsupported-language');

  const chunks = chunkDocument(doc, spec.chunkChars);
  const selected = chunks.slice(0, spec.maxChunks);
  const report: AiReport = {
    engine: spec.engine,
    rejectedQuotes: 0,
    invalidResponses: 0,
    chunks: chunks.length,
    chunksRead: 0,
  };
  const findings: Finding[] = [];
  const warnings: AnalysisErrorCode[] = [];
  let analyzedCharacters = 0;

  for (const [index, chunk] of selected.entries()) {
    if (options.signal?.aborted) break;
    let raw: string;
    try {
      raw = await spec.runChunk(buildPrompt(chunk), language, options.signal);
    } catch (error) {
      const code = errorCode(error);
      // Aucun morceau lu : l'erreur est bloquante. Sinon, analyse partielle signalée.
      if (report.chunksRead === 0) return failure(doc, language, code, report);
      warnings.push(code);
      break;
    }
    const parsed = acceptAiPoints(doc, chunk, raw);
    report.rejectedQuotes += parsed.rejected;
    if (parsed.invalid) {
      // Réponse illisible : ce morceau ne compte pas comme lu.
      report.invalidResponses++;
    } else {
      report.chunksRead++;
      analyzedCharacters += chunk.end - chunk.start;
      findings.push(...parsed.findings);
    }
    options.onProgress?.(index + 1, selected.length);
  }

  if (report.chunksRead === 0) {
    return failure(
      doc,
      language,
      report.invalidResponses > 0 ? 'ai-invalid-response' : 'ai-failed',
      report,
    );
  }
  const unique = dedupeFindings(findings);
  const stats = computeStats(doc, unique);
  stats.analyzedCharacters = analyzedCharacters;
  stats.coverage =
    doc.originalLength === 0 ? 0 : Math.min(1, analyzedCharacters / doc.originalLength);
  if (report.invalidResponses > 0) warnings.unshift('ai-invalid-response');
  if (doc.truncated || selected.length < chunks.length) warnings.unshift('too-long');
  return {
    ok: true,
    catalogVersion: CATALOG_VERSION,
    language,
    findings: unique,
    stats,
    warnings,
    ai: report,
  };
}
