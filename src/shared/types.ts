/**
 * Types partagés entre les modules (détecteur, analyseur, PDF, UI, service worker).
 * Toutes les structures qui transitent entre contextes (page, service worker, panneau)
 * restent sérialisables en JSON.
 */

/** Langues prises en charge par l'analyseur. `other` = langue détectée mais non prise en charge. */
export type DocLanguage = 'fr' | 'en' | 'other';

export type Severity = 'red' | 'orange' | 'green';

/** Nature du document analysé. */
export type DocKind = 'html' | 'pdf' | 'text';

/** Un bloc de texte (paragraphe, titre, clause) et sa position dans le texte normalisé. */
export interface TextBlock {
  /** Index de début (inclus) dans `SourceDocument.text`. */
  start: number;
  /** Index de fin (exclu) dans `SourceDocument.text`. */
  end: number;
  /** Titre de section le plus proche, si connu. */
  heading?: string;
  /** Page (1 = première page) pour un PDF. */
  page?: number;
  /** Frame d'origine (0 = frame principale) pour une page HTML. */
  frameId?: number;
  /** Vrai si le bloc est lui-même un titre. */
  isHeading?: boolean;
}

/** Document prêt à être analysé : le texte exact sur lequel portent les citations. */
export interface SourceDocument {
  url: string;
  title: string;
  kind: DocKind;
  /** Texte normalisé (espaces compactés) : toutes les citations en sont des sous-chaînes exactes. */
  text: string;
  blocks: TextBlock[];
  /** Longueur du texte avant troncature éventuelle (en caractères). */
  originalLength: number;
  /** Vrai si le texte a été tronqué avant analyse. */
  truncated: boolean;
  /** Nombre de pages (PDF) ; pages réellement lues si tronqué. */
  pageCount?: number;
  pagesRead?: number;
}

/** Un point relevé par l'analyseur. */
export interface Finding {
  ruleId: string;
  severity: Severity;
  /** Libellé court en français (titre du point). */
  label: string;
  /** Phrase claire en français qui explique le point. */
  explanation: string;
  /** Citation exacte : `text.slice(start, end)` du document analysé. */
  quote: string;
  start: number;
  end: number;
  /**
   * Phrase entière d'où vient la citation, quand celle-ci n'en est qu'une fenêtre (phrase longue) :
   * `text.slice(contextStart, contextEnd)`. Sert au calibrage du verdict, jamais affichée.
   */
  contextStart?: number;
  contextEnd?: number;
  page?: number;
  frameId?: number;
  heading?: string;
  /** Vrai si le point vert provient d'une clause négative explicite (« nous ne vendons pas… »). */
  fromNegation?: boolean;
  /** Origine du point : règles locales ou IA (étiqueté « généré par IA »). */
  origin: 'rules' | 'ai';
}

export interface AnalysisStats {
  characters: number;
  words: number;
  /** Temps de lecture estimé, en minutes (arrondi au supérieur). */
  readingMinutes: number;
  /** Nombre de points distincts (règles déclenchées) par gravité. */
  points: Record<Severity, number>;
  /** Nombre de passages cités par gravité. */
  passages: Record<Severity, number>;
  /** Part du document couverte par l'analyse, entre 0 et 1. */
  coverage: number;
  analyzedCharacters: number;
}

export type AnalysisErrorCode =
  | 'no-legal-document'
  | 'unreadable-text'
  | 'unsupported-language'
  | 'pdf-password'
  | 'pdf-protected'
  | 'pdf-no-text-layer'
  | 'pdf-invalid'
  | 'pdf-unreachable'
  | 'file-access-required'
  | 'injection-blocked'
  | 'restricted-page'
  | 'too-long'
  /** Moteur d'IA indisponible sur cet appareil (modèle absent, matériel insuffisant). */
  | 'ai-unavailable'
  /** Autorisation d'accès au service d'IA non accordée. */
  | 'ai-permission-missing'
  /** Le service d'IA a renvoyé une erreur ou n'a pas répondu. */
  | 'ai-failed'
  /** Réponse du service d'IA illisible (JSON invalide ou non conforme). */
  | 'ai-invalid-response';

export interface AnalysisResult {
  ok: boolean;
  /** Version du catalogue de règles utilisé. */
  catalogVersion: string;
  language: DocLanguage;
  findings: Finding[];
  stats: AnalysisStats;
  /** Erreur bloquante : aucun résumé n'est produit. */
  error?: AnalysisErrorCode;
  /** Avertissements non bloquants (ex. analyse partielle). */
  warnings: AnalysisErrorCode[];
  /** Présent quand l'analyse vient d'un moteur d'IA facultatif. */
  ai?: AiReport;
}

/** Bilan d'une analyse par IA : citations rejetées et morceaux de texte réellement lus. */
export interface AiReport {
  engine: 'chrome-builtin' | 'remote';
  /** Points rejetés parce que leur citation n'est pas une sous-chaîne exacte du texte. */
  rejectedQuotes: number;
  /** Réponses illisibles (JSON invalide ou non conforme au schéma). */
  invalidResponses: number;
  chunks: number;
  chunksRead: number;
}

/** Résultat de la détection dans une frame. */
export type DetectionVerdict = 'legal-document' | 'links-to-legal' | 'none';

export type LegalDocType = 'terms' | 'privacy' | 'cookies' | 'legal-notice' | 'sales' | 'unknown';

export interface LegalLink {
  href: string;
  text: string;
  type: LegalDocType;
  score: number;
  /** Où le lien a été trouvé. */
  context: 'footer' | 'banner' | 'checkbox' | 'body';
  sameOrigin: boolean;
}

export interface DetectionSignal {
  name: string;
  weight: number;
}

export interface DetectionResult {
  verdict: DetectionVerdict;
  score: number;
  docType: LegalDocType;
  signals: DetectionSignal[];
  links: LegalLink[];
  /** Vrai si le document juridique est affiché dans une fenêtre modale. */
  inModal: boolean;
}
