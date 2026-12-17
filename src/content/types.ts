/**
 * Interface exposée par le script de contenu dans son monde isolé (`globalThis.__cguLens`), et
 * vues sérialisables renvoyées au panneau par chrome.scripting.executeScript.
 */
import type { RawBlock } from '../analyzer/text';
import type { Asymmetry } from '../consent/consent';
import type { HideReport } from '../consent/hide';
import type { MinimumStatus } from '../consent/minimum';
import type { ButtonKind, PurposeContext, PurposeKind } from '../consent/labels';
import type { DetectionResult } from '../shared/types';

export const PAGE_API_VERSION = 3;

export interface FrameReading {
  url: string;
  title: string;
  /** Attribut lang du document (peut être vide). */
  lang: string;
  /** Type MIME du document (« application/pdf » dans la visionneuse PDF de Chrome). */
  contentType: string;
  isTop: boolean;
  detection: DetectionResult;
  /** Blocs de texte de la zone lue (modale juridique, sinon zone principale). */
  blocks: RawBlock[];
  /**
   * Cadres d'un autre site qui contiennent probablement un bandeau de consentement ou un
   * document juridique : en mode à la demande, Chrome n'en donne pas l'accès.
   */
  foreignFrames: ForeignFrame[];
}

export interface ForeignFrame {
  origin: string;
  cmp: string | null;
  legal: boolean;
}

export interface ToggleView {
  id: number;
  label: string;
  title: string;
  kind: PurposeKind;
  checked: boolean;
  disabled: boolean;
  context: PurposeContext;
}

export interface ButtonView {
  label: string;
  kind: ButtonKind;
}

export interface ConsentView {
  cmp: string | null;
  /** Texte visible du bandeau, en paragraphes (boutons exclus), pour expliquer ses catégories. */
  paragraphs: string[];
  tcf: boolean;
  toggles: ToggleView[];
  buttons: ButtonView[];
  asymmetries: Asymmetry[];
  cookieWall: boolean;
}

export interface ChangeView {
  id: number;
  label: string;
  title: string;
  kind: PurposeKind;
  from: boolean;
  to: boolean;
  undone: boolean;
}

export interface FailedView {
  label: string;
  reason: string;
}

export interface ApplyView {
  consent: ConsentView;
  changes: ChangeView[];
  failed: FailedView[];
  /** Libellé du bouton mis en évidence : c'est à la personne de cliquer dessus. */
  validateLabel: string | null;
}

/** Résultat de « Minimum » renvoyé au panneau. */
export interface MinimumView {
  status: MinimumStatus;
  /** Cases décochées par Minimum (titre, état avant et après). */
  changes: ChangeView[];
  failed: FailedView[];
  /** Libellé du bouton activé (refus ou enregistrement), `null` si aucun. */
  clicked: string | null;
  clickedKind: 'reject-all' | 'save-choices' | null;
  openedSettings: boolean;
  closed: boolean;
  /** Ce que le site a enregistré en réponse (clés seulement, jamais les valeurs). */
  written: { area: 'cookie' | 'local'; key: string; created: boolean }[];
  /** Cases indispensables laissées actives. */
  kept: string[];
}

export interface MinimumUndoView {
  restored: string[];
  failed: string[];
  /** La page va se recharger pour que le bandeau réapparaisse. */
  reloading: boolean;
}

export type SelfFetch =
  | { ok: true; base64: string; size: number; contentType: string }
  | { ok: false; reason: 'http' | 'too-large' | 'network'; status?: number };

/** Document lié (politique, CGU) relu depuis le site affiché, même origine uniquement. */
export type DocFetch =
  | { ok: true; kind: 'html'; html: string; url: string }
  | { ok: true; kind: 'pdf'; base64: string; url: string }
  | {
      ok: false;
      reason: 'other-site' | 'http' | 'network' | 'too-large' | 'not-document';
      status?: number;
    };

export interface PageApi {
  version: number;
  read(): FrameReading;
  scanConsent(): ConsentView;
  applyDefaults(): Promise<ApplyView>;
  undo(changeId: number): Promise<ApplyView>;
  undoAll(): Promise<ApplyView>;
  /** Met en évidence une citation dans la page ; `false` si le passage est introuvable. */
  highlight(quote: string): boolean;
  clearHighlight(): void;
  /** Noms des permissions de site accordées (API Permissions de la page). */
  grantedPermissions(): Promise<string[]>;
  /** Relit le document affiché depuis son adresse (visionneuse PDF), même origine. */
  fetchSelf(maxBytes: number): Promise<SelfFetch>;
  /**
   * Lit un document lié sur la même origine que la page (GET, sans cookies). Refuse tout autre
   * site : la lecture d'un document lié ne contacte que le site déjà ouvert.
   */
  fetchDocument(url: string, maxBytes: number): Promise<DocFetch>;
  /** « Minimum » : uniquement sur clic de la personne dans le panneau. */
  minimum(): Promise<MinimumView>;
  /** Efface ce que le site a enregistré après « Minimum », puis recharge la page. */
  undoMinimum(): Promise<MinimumUndoView>;
  /** Masque le bandeau à l'affichage, sans rien cliquer ni accepter ; rend le défilement. */
  hideBanner(): HideReport;
  /** Réaffiche le bandeau masqué, à l'identique. */
  showBanner(): void;
  bannerHidden(): boolean;
  /**
   * Ouvre le pop-up dans la frame principale (clic sur l'icône ou mode automatique). Renvoie
   * `false` s'il n'a pas été ouvert (déjà vu sur ce site en mode automatique, rien à signaler).
   */
  showPopup(trigger: 'icon' | 'auto'): Promise<boolean>;
  hidePopup(): void;
}

/** Accès typé à l'interface installée dans le monde isolé (absente si non injectée). */
export function pageApiOf(scope: object): PageApi | undefined {
  return (scope as { __cguLens?: PageApi }).__cguLens;
}
