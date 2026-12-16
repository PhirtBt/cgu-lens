/**
 * Worker d'analyse : construit le document et applique les règles hors du fil principal du
 * panneau, en signalant l'avancement. Aucun accès réseau, aucune API d'extension.
 */
import { analyzeDocument } from '../analyzer/analyze';
import { buildDocument, type BuildOptions, type RawBlock } from '../analyzer/text';
import type { AnalysisResult, SourceDocument } from '../shared/types';

export interface AnalysisRequest {
  id: number;
  blocks: RawBlock[];
  options: BuildOptions;
}

export type AnalysisReply =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'done'; doc: SourceDocument; result: AnalysisResult };

interface WorkerScope {
  onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage(message: AnalysisReply): void;
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, blocks, options } = event.data;
  const doc = buildDocument(blocks, options);
  const result = analyzeDocument(doc, {
    onProgress: (done, total) => {
      scope.postMessage({ id, type: 'progress', done, total });
    },
  });
  scope.postMessage({ id, type: 'done', doc, result });
};
