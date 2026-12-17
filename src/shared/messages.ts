/**
 * Messages échangés entre la page (script de contenu), le service worker et le panneau.
 * Toutes les structures sont sérialisables en JSON ; chaque message reçu est vérifié avant usage.
 */
import type { RawBlock } from '../analyzer/text';
import type { DetectionVerdict, LegalDocType } from './types';

export type ToBackground =
  /** Mode automatique : résultat de la détection dans la frame principale (badge, bannière). */
  | { type: 'detected'; verdict: DetectionVerdict; docType: LegalDocType; consent: boolean }
  /**
   * Relevés à ajouter au registre local (écrivain unique : le service worker). Non typés ici :
   * le service worker les vérifie un par un (`sanitizeObservations`) avant toute écriture.
   */
  | { type: 'record'; observations: unknown[] }
  /** Clic sur « Détails » dans le pop-up : ouverture du panneau (geste de la personne). */
  | { type: 'open-panel' }
  /** « Registre et réglages » dans le pop-up. */
  | { type: 'open-dashboard' }
  /** Analyse d'un document lu par le pop-up (page ou document lié du même site). */
  | { type: 'analyze'; url: string; title: string; blocks: RawBlock[] }
  /** Mode automatique : premier pop-up pour ce site pendant la session ? */
  | { type: 'popup-once'; origin: string }
  /** « Minimum » dans les cadres de l'onglet (bandeau hébergé par un autre site). */
  | { type: 'minimum-frames' }
  /** Verdict affiché par le pop-up, gardé pour l'onglet (sans citation). */
  | { type: 'popup-verdict'; summary: Record<string, unknown> }
  /** Activation ou arrêt du mode automatique (après accord ou retrait de l'autorisation). */
  | { type: 'sync-auto-mode' }
  /** Gestion du registre depuis le tableau de bord (le service worker reste seul à écrire). */
  | { type: 'registry-remove'; ids: string[] }
  | { type: 'registry-import'; text: string }
  | { type: 'registry-clear' };

export interface OpenPanelReply {
  opened: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VERDICTS: readonly DetectionVerdict[] = ['legal-document', 'links-to-legal', 'none'];
const DOC_TYPES: readonly LegalDocType[] = [
  'terms',
  'privacy',
  'cookies',
  'legal-notice',
  'sales',
  'unknown',
];

/** Blocs de texte d'une page (au plus 20 000 blocs et 3 millions de caractères). */
function parseBlocks(value: unknown): RawBlock[] | null {
  if (!Array.isArray(value) || value.length > 20_000) return null;
  const blocks: RawBlock[] = [];
  let total = 0;
  for (const item of value) {
    if (!isRecord(item) || typeof item.text !== 'string') return null;
    total += item.text.length;
    if (total > 3_000_000) return null;
    const block: RawBlock = { text: item.text };
    if (typeof item.heading === 'string') block.heading = item.heading;
    if (item.isHeading === true) block.isHeading = true;
    blocks.push(block);
  }
  return blocks;
}

/** Vérifie la forme d'un message reçu ; renvoie `null` s'il est inconnu ou mal formé. */
export function parseToBackground(value: unknown): ToBackground | null {
  if (!isRecord(value)) return null;
  switch (value.type) {
    case 'detected': {
      const verdict = VERDICTS.find((v) => v === value.verdict);
      const docType = DOC_TYPES.find((d) => d === value.docType);
      if (!verdict || !docType || typeof value.consent !== 'boolean') return null;
      return { type: 'detected', verdict, docType, consent: value.consent };
    }
    case 'record': {
      const observations: unknown = value.observations;
      return Array.isArray(observations) ? { type: 'record', observations } : null;
    }
    case 'open-panel':
      return { type: 'open-panel' };
    case 'open-dashboard':
      return { type: 'open-dashboard' };
    case 'analyze': {
      const blocks = parseBlocks(value.blocks);
      if (typeof value.url !== 'string' || typeof value.title !== 'string' || !blocks) return null;
      return {
        type: 'analyze',
        url: value.url.slice(0, 4_000),
        title: value.title.slice(0, 500),
        blocks,
      };
    }
    case 'popup-once':
      return typeof value.origin === 'string' && value.origin.length <= 500
        ? { type: 'popup-once', origin: value.origin }
        : null;
    case 'minimum-frames':
      return { type: 'minimum-frames' };
    case 'popup-verdict': {
      const summary = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'type'));
      return JSON.stringify(summary).length <= 20_000 ? { type: 'popup-verdict', summary } : null;
    }
    case 'sync-auto-mode':
      return { type: 'sync-auto-mode' };
    case 'registry-remove': {
      const ids: unknown = value.ids;
      return Array.isArray(ids) && ids.every((id) => typeof id === 'string')
        ? { type: 'registry-remove', ids: ids.slice(0, 10_000) }
        : null;
    }
    case 'registry-import':
      // Un export valide pèse au plus quelques Mo (10 000 entrées bornées).
      return typeof value.text === 'string' && value.text.length <= 20_000_000
        ? { type: 'registry-import', text: value.text }
        : null;
    case 'registry-clear':
      return { type: 'registry-clear' };
    default:
      return null;
  }
}

/** Demande d'analyse déposée par le service worker après un clic sur l'icône. */
export const PENDING_KEY = 'pendingAnalysis';

export interface PendingAnalysis {
  tabId: number;
  windowId: number;
  at: number;
}

export function parsePending(value: unknown): PendingAnalysis | null {
  if (!isRecord(value)) return null;
  const { tabId, windowId, at } = value;
  if (typeof tabId !== 'number' || typeof windowId !== 'number' || typeof at !== 'number') {
    return null;
  }
  return { tabId, windowId, at };
}
