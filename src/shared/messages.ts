/**
 * Messages échangés entre la page (script de contenu), le service worker et le panneau.
 * Toutes les structures sont sérialisables en JSON ; chaque message reçu est vérifié avant usage.
 */
import type { DetectionVerdict, LegalDocType } from './types';

export type ToBackground =
  /** Mode automatique : résultat de la détection dans la frame principale (badge, bannière). */
  | { type: 'detected'; verdict: DetectionVerdict; docType: LegalDocType; consent: boolean }
  /**
   * Relevés à ajouter au registre local (écrivain unique : le service worker). Non typés ici :
   * le service worker les vérifie un par un (`sanitizeObservations`) avant toute écriture.
   */
  | { type: 'record'; observations: unknown[] }
  /** Clic sur « Voir l'analyse » dans la bannière : ouverture du panneau si Chrome l'accepte. */
  | { type: 'open-panel' }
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
