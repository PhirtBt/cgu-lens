/**
 * Moteur « modèle intégré à Chrome » (API Prompt, `LanguageModel`), disponible dans les
 * extensions à partir de Chrome 138 : le modèle tourne sur l'appareil, aucun texte n'est envoyé.
 * Source : https://developer.chrome.com/docs/extensions/ai/prompt-api (consultée le 16/12/2026).
 *
 * Le premier usage télécharge le modèle (plusieurs Go) : Chrome l'exige après un geste de la
 * personne, et ce téléchargement vient de Chrome, pas de l'extension.
 */
import type { Summarizer } from './engine';
import { AI_RESPONSE_SCHEMA } from './prompt';
import { AiEngineError, runAiAnalysis } from './run';

export type BuiltinAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

export interface LanguageModelSessionLike {
  prompt(
    input: string,
    options?: { responseConstraint?: object; signal?: AbortSignal },
  ): Promise<string>;
  destroy(): void;
}

export interface LanguageModelLike {
  availability(options?: object): Promise<string>;
  create(options?: object): Promise<LanguageModelSessionLike>;
}

/** Morceaux courts : la fenêtre de contexte du modèle embarqué est limitée. */
export const BUILTIN_CHUNK_CHARS = 6_000;
export const BUILTIN_MAX_CHUNKS = 12;

function hasMethod(value: object, name: string): boolean {
  return typeof (value as Record<string, unknown>)[name] === 'function';
}

/** Renvoie l'API si le navigateur la propose, sinon `null` (aucune erreur). */
export function findLanguageModel(scope: object = globalThis): LanguageModelLike | null {
  const candidate = (scope as { LanguageModel?: unknown }).LanguageModel;
  if (typeof candidate !== 'function' && (typeof candidate !== 'object' || candidate === null)) {
    return null;
  }
  return hasMethod(candidate, 'availability') && hasMethod(candidate, 'create')
    ? (candidate as LanguageModelLike)
    : null;
}

export function modelOptions(language: 'fr' | 'en'): object {
  return {
    expectedInputs: [{ type: 'text', languages: [language] }],
    expectedOutputs: [{ type: 'text', languages: ['fr'] }],
  };
}

const KNOWN: readonly BuiltinAvailability[] = [
  'unavailable',
  'downloadable',
  'downloading',
  'available',
];

export async function builtinAvailability(
  api: LanguageModelLike | null,
  language: 'fr' | 'en' = 'fr',
): Promise<BuiltinAvailability> {
  if (!api) return 'unavailable';
  try {
    const status = await api.availability(modelOptions(language));
    return KNOWN.find((known) => known === status) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export function createBuiltinSummarizer(api: LanguageModelLike): Summarizer {
  return {
    id: 'chrome-builtin',
    local: true,
    summarize(doc, options = {}) {
      return runAiAnalysis(
        doc,
        {
          engine: 'chrome-builtin',
          chunkChars: BUILTIN_CHUNK_CHARS,
          maxChunks: BUILTIN_MAX_CHUNKS,
          async runChunk(prompt, language, signal) {
            const status = await builtinAvailability(api, language);
            if (status === 'unavailable') {
              throw new AiEngineError('ai-unavailable', 'Modèle intégré indisponible');
            }
            const createOptions = signal
              ? { ...modelOptions(language), signal }
              : modelOptions(language);
            const session = await api.create(createOptions);
            try {
              const promptOptions = signal
                ? { responseConstraint: AI_RESPONSE_SCHEMA, signal }
                : { responseConstraint: AI_RESPONSE_SCHEMA };
              return await session.prompt(prompt, promptOptions);
            } finally {
              session.destroy();
            }
          },
        },
        options,
      );
    },
  };
}
