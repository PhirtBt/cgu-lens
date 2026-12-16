/**
 * Moteur « service d'IA avec votre clé » : envoie le texte à une adresse choisie par la
 * personne, après un aperçu exact de ce qui part. Désactivé par défaut ; l'autorisation d'accès
 * à l'hôte n'est demandée qu'à l'activation.
 *
 * Deux formats de requête : « chat/completions » (Mistral AI et services compatibles) et l'API
 * native d'Ollama, qui tourne sur l'ordinateur de la personne.
 * Sources (consultées le 16/12/2026) :
 * https://docs.mistral.ai/inference/conversations/structured-output/custom
 * https://docs.ollama.com/capabilities/structured-outputs et https://docs.ollama.com/faq
 */
import type { Summarizer } from './engine';
import { AI_RESPONSE_SCHEMA } from './prompt';
import { AiEngineError, runAiAnalysis } from './run';

export type RemoteFormat = 'chat-completions' | 'ollama-chat';

export interface RemoteConfig {
  format: RemoteFormat;
  endpoint: string;
  model: string;
  /** Clé d'API : stockée dans chrome.storage.local, non chiffrée. */
  apiKey?: string;
}

export interface RemotePreset {
  id: 'mistral' | 'ollama';
  label: string;
  format: RemoteFormat;
  endpoint: string;
  model: string;
  /** Page officielle sur l'usage des données (conservation, entraînement). */
  policyUrl: string;
  /** Vrai si le service tourne sur l'ordinateur de la personne. */
  local: boolean;
}

export const REMOTE_PRESETS: readonly RemotePreset[] = [
  {
    id: 'mistral',
    label: 'Mistral AI (API, serveurs de Mistral AI)',
    format: 'chat-completions',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    model: 'mistral-small-latest',
    policyUrl:
      'https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models',
    local: false,
  },
  {
    id: 'ollama',
    label: 'Ollama (sur votre ordinateur)',
    format: 'ollama-chat',
    endpoint: 'http://localhost:11434/api/chat',
    model: 'mistral',
    policyUrl: 'https://docs.ollama.com/faq',
    local: true,
  },
];

export const REMOTE_CHUNK_CHARS = 30_000;
export const REMOTE_MAX_CHUNKS = 6;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Origine autorisée pour un service : https obligatoire, sauf sur l'ordinateur local.
 * Renvoie `null` pour toute autre adresse (http distant, identifiants dans l'URL, autre schéma).
 */
export function endpointOrigin(endpoint: string): string | null {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.username !== '' || url.password !== '') return null;
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && LOOPBACK.has(url.hostname)) return url.origin;
  return null;
}

/** Motif d'autorisation d'hôte à demander pour ce service (le port n'en fait pas partie). */
export function hostPermissionPattern(endpoint: string): string | null {
  const origin = endpointOrigin(endpoint);
  if (!origin) return null;
  const url = new URL(origin);
  return `${url.protocol}//${url.hostname}/*`;
}

export interface RemoteRequest {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: string;
}

export function buildRemoteRequest(config: RemoteConfig, prompt: string): RemoteRequest {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let body: object;
  if (config.format === 'chat-completions') {
    headers.Accept = 'application/json';
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    body = {
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'points', strict: true, schema: AI_RESPONSE_SCHEMA },
      },
      temperature: 0,
    };
  } else {
    body = {
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
      format: AI_RESPONSE_SCHEMA,
      options: { temperature: 0 },
    };
  }
  return { url: config.endpoint, method: 'POST', headers, body: JSON.stringify(body, null, 2) };
}

export interface RemotePreview {
  host: string;
  url: string;
  /** En-têtes envoyés ; la clé est masquée dans l'aperçu (elle est envoyée telle quelle). */
  headers: Record<string, string>;
  body: string;
}

export function previewRemoteRequest(config: RemoteConfig, prompt: string): RemotePreview {
  const request = buildRemoteRequest(config, prompt);
  const headers = { ...request.headers };
  if (headers.Authorization !== undefined) headers.Authorization = 'Bearer ••••••••';
  return { host: new URL(request.url).host, url: request.url, headers, body: request.body };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Extrait le texte de la réponse du modèle, ou `null` si la forme est inattendue. */
export function parseRemoteResponse(format: RemoteFormat, json: unknown): string | null {
  if (!isRecord(json)) return null;
  if (format === 'chat-completions') {
    const choices = json.choices;
    if (!Array.isArray(choices)) return null;
    const first: unknown = choices[0];
    if (!isRecord(first) || !isRecord(first.message)) return null;
    const content = first.message.content;
    return typeof content === 'string' ? content : null;
  }
  if (!isRecord(json.message)) return null;
  const content = json.message.content;
  return typeof content === 'string' ? content : null;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createRemoteSummarizer(config: RemoteConfig, fetchImpl: FetchLike): Summarizer {
  const origin = endpointOrigin(config.endpoint);
  return {
    id: 'remote',
    local: origin !== null && LOOPBACK.has(new URL(origin).hostname),
    summarize(doc, options = {}) {
      return runAiAnalysis(
        doc,
        {
          engine: 'remote',
          chunkChars: REMOTE_CHUNK_CHARS,
          maxChunks: REMOTE_MAX_CHUNKS,
          async runChunk(prompt, _language, signal) {
            if (!origin) throw new AiEngineError('ai-failed', 'Adresse du service refusée');
            const request = buildRemoteRequest(config, prompt);
            const init: RequestInit = {
              method: request.method,
              headers: request.headers,
              body: request.body,
              credentials: 'omit',
              cache: 'no-store',
              referrerPolicy: 'no-referrer',
            };
            if (signal) init.signal = signal;
            let response: Response;
            try {
              response = await fetchImpl(request.url, init);
            } catch {
              throw new AiEngineError('ai-failed', 'Service injoignable');
            }
            if (!response.ok) {
              throw new AiEngineError('ai-failed', `Réponse HTTP ${response.status}`);
            }
            let json: unknown;
            try {
              json = await response.json();
            } catch {
              throw new AiEngineError('ai-invalid-response', 'Réponse non JSON');
            }
            const content = parseRemoteResponse(config.format, json);
            if (content === null) {
              throw new AiEngineError('ai-invalid-response', 'Réponse sans contenu');
            }
            return content;
          },
        },
        options,
      );
    },
  };
}
