/**
 * Moteurs d'analyse interchangeables derrière une interface commune.
 *
 * Seul le moteur « règles locales » est actif par défaut. Les moteurs d'IA sont facultatifs et
 * désactivés tant que la personne ne les a pas choisis : leurs points sont étiquetés « généré par
 * IA » et chaque citation est vérifiée (sous-chaîne exacte du texte analysé), sinon rejetée.
 */
import { analyzeDocument } from '../analyzer/analyze';
import type { AnalysisResult, SourceDocument } from '../shared/types';

export type EngineId = 'rules' | 'chrome-builtin' | 'remote';

export interface EngineOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export interface Summarizer {
  readonly id: EngineId;
  /** Vrai si aucun texte ne quitte l'appareil. */
  readonly local: boolean;
  summarize(doc: SourceDocument, options?: EngineOptions): Promise<AnalysisResult>;
}

/** Moteur par défaut : catalogue de règles versionné, exécuté en local, sans aucun appel réseau. */
export const rulesSummarizer: Summarizer = {
  id: 'rules',
  local: true,
  summarize(doc, options = {}) {
    const result = analyzeDocument(
      doc,
      options.onProgress === undefined ? {} : { onProgress: options.onProgress },
    );
    return Promise.resolve(result);
  },
};
