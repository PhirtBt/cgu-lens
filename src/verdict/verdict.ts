/**
 * Verdict d'une page : un niveau parmi quatre, et ses raisons, chacune avec sa preuve citée.
 *
 * Échelle (critères écrits ici et testés dans tests/unit/verdict) :
 * - « normal » : pratique courante et encadrée (cookies techniques, mesure d'audience, refus
 *   aussi simple qu'accepter, clauses contractuelles ordinaires). Aucune alerte ;
 * - « note » (à noter) : collecte ou partage courant mais facultatif : publicité refusable dans un
 *   bandeau conforme, partenaires annoncés, renouvellement automatique, partage avec des
 *   partenaires, transfert hors UE encadré par des garanties citées ;
 * - « risky » (risqué) : suivi inter-sites, revente de données, transfert hors UE sans garantie
 *   citée, entraînement d'IA sur vos données, refus compliqué ou pénalisé par le bandeau,
 *   licence étendue sur vos contenus, conditions modifiables à tout moment sans préavis promis ;
 * - « abusive » (abusif) : refus impossible ou payant, cession large de vos contenus (au moins
 *   trois marques d'étendue dans la citation affichée : perpétuelle, irrévocable, cessible,
 *   sous-licenciable, toutes fins ; une licence « étendue » se juge sur la phrase entière),
 *   renonciation aux recours, conservation sans limite de données identifiantes, modification
 *   « sans préavis » écrite en toutes lettres. Un seul motif suffit, mais seulement avec une
 *   citation exacte du texte : sans preuve, il redescend à « risqué ».
 *
 * Une licence limitée au fonctionnement du service (« pour fournir le service ») reste « à
 * noter » ; des données gardées sans limite après retrait de ce qui identifie aussi.
 *
 * Un cookie n'est pas grave en soi : c'est le contexte qui compte (finalité, partage, possibilité
 * de refuser). Un bandeau où « Tout refuser » est aussi visible que « Tout accepter » ne dépasse
 * jamais « à noter ». Fonctions pures, sans navigateur.
 */
import { rx } from '../analyzer/regex';
import { categoriesIn, partnerCount, type CookieCategoryId } from '../consent/categories';
import { COOKIE_WALL } from '../consent/labels';
import type { ButtonKind } from '../consent/labels';
import type { Finding, Severity, SourceDocument, AnalysisResult } from '../shared/types';

export type Level = 'normal' | 'note' | 'risky' | 'abusive';
export const LEVELS: readonly Level[] = ['normal', 'note', 'risky', 'abusive'];

export function levelRank(level: Level): number {
  return LEVELS.indexOf(level);
}

export type ReasonId =
  // Bandeau de consentement
  | 'banner-ads'
  | 'banner-partners'
  | 'banner-hard-refusal'
  | 'banner-penalized-refusal'
  | 'banner-no-refusal'
  | 'banner-paid-refusal'
  // Documents (règles du catalogue)
  | 'cross-site-tracking'
  | 'data-sale'
  | 'outside-eu'
  | 'outside-eu-framed'
  | 'ai-training'
  | 'content-license'
  | 'content-license-wide'
  | 'content-license-service'
  | 'waived-remedies'
  | 'unannounced-changes'
  | 'changes-anytime'
  | 'kept-forever'
  | 'kept-forever-anonymised'
  | 'auto-renewal'
  | 'partner-sharing';

/** Preuve : citation exacte (sous-chaîne du texte source) et son origine. */
export interface Evidence {
  quote: string;
  /** Adresse du document, ou « banner » pour le texte et les boutons du bandeau. */
  source: string;
}

export interface Reason {
  id: ReasonId;
  level: Level;
  /** Nombre affiché avec le libellé (partenaires). */
  count?: number;
  evidence: Evidence | null;
}

export interface Verdict {
  level: Level;
  /** Raison qui donne son titre au verdict (`null` : rien d'anormal). */
  headline: Reason | null;
  /** Toutes les raisons, une par motif, de la plus grave à la moins grave. */
  reasons: Reason[];
  /** Mots-clés affichés sous le titre : les autres raisons, au plus 3, sans doublon du titre. */
  keywords: Reason[];
}

// --- Bandeau ------------------------------------------------------------------------------

/** Ce que le bandeau montre, relevé dans la page (texte visible et boutons). */
export interface BannerInput {
  paragraphs: readonly string[];
  buttons: readonly { label: string; kind: ButtonKind }[];
  toggles: readonly { title: string }[];
  asymmetries: readonly string[];
  cookieWall: boolean;
}

export interface BannerFacts {
  categories: CookieCategoryId[];
  partners: number | null;
  hasAccept: boolean;
  hasReject: boolean;
  hasSettings: boolean;
  /** Un bouton ferme le bandeau sans rien accepter (« × », « Fermer »). */
  hasClose: boolean;
  asymmetries: string[];
  /** Mur de cookies, avec sa preuve (texte du bandeau ou libellé du bouton payant). */
  paidRefusal: Evidence | null;
  cookieWall: boolean;
  /** Phrase qui annonce une perte en cas de refus. */
  penalty: Evidence | null;
  /** Libellé exact du seul bouton d'acceptation (preuve d'un refus impossible). */
  acceptLabel: string | null;
}

/** Catégories facultatives qui exposent la personne au-delà de la mesure d'audience. */
const EXPOSING: readonly CookieCategoryId[] = [
  'ads',
  'third-parties',
  'personalization',
  'social',
  'geolocation',
  'account',
];

const CLOSE_LABEL = rx(
  '^(?:[×✕✖x]|fermer|close|dismiss|fermer (?:le|ce) bandeau|close (?:banner|dialog))$',
);

/** Phrase qui annonce ce que l'on perd en refusant (« en cas de refus, l'accès… ne sera plus… »). */
const PENALTY = rx(
  "\\b(?:en cas de refus|si vous (?:refusez|ne consentez pas)|à défaut de consentement|if you (?:refuse|decline|do not consent)|should you (?:refuse|decline))\\b[^.]{0,160}?\\b(?:ne sera plus (?:possible|accessible|gratuit)|ne pourrez plus|plus possible gratuitement|payant|accès (?:sera )?(?:limité|restreint|bloqué)|n['’]aurez (?:plus )?(?:pas )?accès|will (?:no longer|not) be (?:able|available|free)|won['’]t be able|limited access|lose access)",
);

function exactMatch(texts: readonly string[], pattern: RegExp): Evidence | null {
  for (const text of texts) {
    const match = pattern.exec(text);
    if (match && match[0].length > 0) {
      // Phrase entière autour de la correspondance : plus parlante, toujours une sous-chaîne.
      const before = text.lastIndexOf('. ', match.index);
      const start = before < 0 ? 0 : before + 2;
      const stop = text.indexOf('.', match.index + match[0].length);
      const end = stop < 0 ? text.length : stop + 1;
      return { quote: text.slice(start, end).trim(), source: 'banner' };
    }
  }
  return null;
}

export function bannerFacts(view: BannerInput): BannerFacts {
  const text = view.paragraphs.join('\n');
  const categories = new Set(categoriesIn(text));
  for (const toggle of view.toggles)
    for (const id of categoriesIn(toggle.title)) categories.add(id);
  const accept = view.buttons.filter((b) => b.kind === 'accept-all');
  const purchase = view.buttons.find((b) => b.kind === 'purchase');
  let paidRefusal = exactMatch(view.paragraphs, COOKIE_WALL);
  if (!paidRefusal && view.cookieWall && purchase) {
    paidRefusal = { quote: purchase.label, source: 'banner' };
  }
  let partners: number | null = null;
  for (const paragraph of view.paragraphs) {
    const count = partnerCount(paragraph);
    if (count !== undefined) {
      partners = count;
      break;
    }
  }
  return {
    categories: [...categories],
    partners,
    hasAccept: accept.length > 0,
    hasReject: view.buttons.some((b) => b.kind === 'reject-all'),
    hasSettings: view.buttons.some((b) => b.kind === 'settings' || b.kind === 'save-choices'),
    hasClose: view.buttons.some((b) => CLOSE_LABEL.test(b.label.trim())),
    asymmetries: [...view.asymmetries],
    paidRefusal,
    cookieWall: view.cookieWall,
    penalty: exactMatch(view.paragraphs, PENALTY),
    acceptLabel: accept.length === 1 ? (accept[0]?.label ?? null) : null,
  };
}

function bannerReasons(facts: BannerFacts): Reason[] {
  const reasons: Reason[] = [];
  const exposing = facts.categories.some((id) => EXPOSING.includes(id));
  // Abusif : refus payant (mur de cookies), avec la phrase ou le bouton qui le prouve.
  if (facts.cookieWall || facts.paidRefusal) {
    reasons.push({ id: 'banner-paid-refusal', level: 'abusive', evidence: facts.paidRefusal });
  }
  // Abusif : aucun moyen de refuser (ni refus, ni réglages, ni fermeture) des traceurs facultatifs.
  if (
    facts.hasAccept &&
    !facts.hasReject &&
    !facts.hasSettings &&
    !facts.hasClose &&
    exposing &&
    !facts.cookieWall
  ) {
    reasons.push({
      id: 'banner-no-refusal',
      level: 'abusive',
      evidence: facts.acceptLabel ? { quote: facts.acceptLabel, source: 'banner' } : null,
    });
  } else if (facts.hasAccept && facts.asymmetries.length > 0 && !facts.cookieWall) {
    // Risqué : refus relégué dans les réglages, présenté comme un lien ou plus petit.
    reasons.push({ id: 'banner-hard-refusal', level: 'risky', evidence: null });
  }
  if (facts.penalty && !facts.cookieWall) {
    reasons.push({ id: 'banner-penalized-refusal', level: 'risky', evidence: facts.penalty });
  }
  // À noter : publicité, partage ou personnalisation, refusables.
  if (exposing && facts.categories.includes('ads')) {
    reasons.push({ id: 'banner-ads', level: 'note', evidence: null });
  }
  if (facts.partners !== null) {
    reasons.push({ id: 'banner-partners', level: 'note', count: facts.partners, evidence: null });
  }
  return reasons;
}

// --- Documents ----------------------------------------------------------------------------

/** Ce qu'un document analysé apporte au verdict. */
export interface DocFacts {
  url: string;
  /** `context` : phrase entière quand la citation n'en est qu'une fenêtre (calibrage seulement). */
  findings: { ruleId: string; severity: Severity; quote: string; context?: string }[];
  /** Le texte cite des garanties pour les transferts hors UE (clauses types, adéquation…). */
  transferGuarantees: boolean;
}

const TRANSFER_GUARANTEES = rx(
  "\\b(?:clauses contractuelles (?:types|standard)|décisions? d['’]adéquation|garanties appropriées|règles d['’]entreprise contraignantes|standard contractual clauses|adequacy decisions?|appropriate safeguards|binding corporate rules|data privacy framework|cadre de protection des données)\\b|\\barticles? 4[56]\\b[^.]{0,100}?\\b(?:RGPD|GDPR)\\b|\\b(?:chapitre V du RGPD|chapter V of the GDPR)\\b",
);

/**
 * Étendue d'une licence sur vos contenus : chaque marque compte un point ; une finalité limitée au
 * fonctionnement du service en retire un. 3 et plus : cession large (abusif) ; 2 : licence
 * étendue (risqué) ; sinon licence ordinaire d'hébergement (à noter).
 */
const LICENSE_BREADTH: readonly RegExp[] = [
  rx('\\b(?:perpetual|perpétuel(?:le)?|pour toute la durée (?:légale )?de protection)\\b'),
  rx('\\b(?:irrevocable|irrévocable)\\b'),
  rx('\\b(?:transferable|transférable|cessible|assign(?:able)?)\\b'),
  rx('\\b(?:sub-?licens\\w*|right to sublicense|sous-licenc\\w*)\\b'),
  rx(
    '\\b(?:for any (?:purpose|reason)|any and all (?:media|purposes)|à toutes fins|à quelque fin que ce soit|(?:sur |dans )?tous (?:les )?(?:médias|supports))\\b',
  ),
];
const LICENSE_LIMITED = rx(
  "\\b(?:for the (?:limited |sole )?purposes? of (?:operating|providing|running|hosting|offering)|(?:solely|only) (?:to|for) (?:the purpose of )?(?:provid|operat|host|run)\\w*|as (?:necessary|needed|required|reasonably necessary) (?:to|for) (?:provide|operate|run|host)|as permitted by [^.]{0,40}functionality|(?:dans le (?:seul )?but|aux (?:seules )?fins|pour les (?:seuls )?besoins) (?:de|d['’]|du) (?:fournir|exploiter|faire fonctionner|héberger|la fourniture|l['’]exploitation|service)|uniquement (?:pour|afin de) (?:fournir|exploiter|faire fonctionner|héberger))\\b",
);

/**
 * Marques comptées dans `text` (la citation affichée, ou la phrase entière) ; la finalité limitée
 * est cherchée dans toute la phrase, même hors de la fenêtre citée.
 */
export function licenseBreadth(text: string, sentence: string = text): number {
  const marks = LICENSE_BREADTH.filter((pattern) => pattern.test(text)).length;
  return Math.max(0, marks - (LICENSE_LIMITED.test(sentence) ? 1 : 0));
}

/** « Sans préavis » écrit en toutes lettres (et non seulement « à tout moment »). */
const EXPLICIT_NO_NOTICE = rx(
  '\\bsans (?:aucun )?(?:préavis|notification|avertissement|information préalable|vous (?:en )?(?:informer|avertir|prévenir))\\b|\\bwithout (?:any )?(?:prior |advance |further )?(?:notice|notification|notifying you|informing you)\\b',
);

/** Données gardées sans limite, mais après retrait de ce qui identifie (journaux agrégés…). */
const DEIDENTIFIED = rx(
  '\\b(?:anonymi[sz]\\w*|aggregat\\w*|agrégé\\w*|statisti\\w*|de-?identif\\w*|(?:remove|delete|strip)\\w* (?:\\w+ ){0,3}(?:both|ip address\\w*|identif\\w*|personal)|(?:supprim|effac|retir)\\w* (?:\\w+ ){0,3}(?:adresses? IP|identifi\\w*|données personnelles))\\b',
);

export function docFacts(
  doc: Pick<SourceDocument, 'url' | 'text'>,
  result: AnalysisResult,
): DocFacts {
  return {
    url: doc.url,
    findings: result.ok
      ? result.findings
          .filter((finding: Finding) => finding.origin === 'rules')
          .map((finding) => {
            const facts: DocFacts['findings'][number] = {
              ruleId: finding.ruleId,
              severity: finding.severity,
              quote: finding.quote,
            };
            if (finding.contextStart !== undefined && finding.contextEnd !== undefined) {
              facts.context = doc.text
                .slice(finding.contextStart, finding.contextEnd)
                .replace(/\n/g, ' ');
            }
            return facts;
          })
      : [],
    transferGuarantees: TRANSFER_GUARANTEES.test(doc.text),
  };
}

/** Règle du catalogue → raison du verdict. Les règles absentes restent dans les Détails. */
const RULE_REASONS: Readonly<Record<string, { id: ReasonId; level: Level }>> = {
  'cross-site-tracking': { id: 'cross-site-tracking', level: 'risky' },
  'data-sale-sharing': { id: 'data-sale', level: 'risky' },
  'transfer-outside-eu': { id: 'outside-eu', level: 'risky' },
  'ai-training': { id: 'ai-training', level: 'risky' },
  'content-license-broad': { id: 'content-license', level: 'abusive' },
  'mandatory-arbitration': { id: 'waived-remedies', level: 'abusive' },
  'class-action-waiver': { id: 'waived-remedies', level: 'abusive' },
  'unilateral-change': { id: 'unannounced-changes', level: 'abusive' },
  'unlimited-retention': { id: 'kept-forever', level: 'abusive' },
  'auto-renewal': { id: 'auto-renewal', level: 'note' },
  'partner-sharing': { id: 'partner-sharing', level: 'note' },
};

function docReasons(facts: DocFacts, refusableTracking: boolean): Reason[] {
  const rules = new Set(facts.findings.map((finding) => finding.ruleId));
  const reasons: Reason[] = [];
  for (const finding of facts.findings) {
    const mapped = RULE_REASONS[finding.ruleId];
    if (!mapped) continue;
    let { id, level } = mapped;
    // Modification annoncée à l'avance : pratique ordinaire, pas un motif.
    if (finding.ruleId === 'unilateral-change' && rules.has('notice-before-change')) continue;
    // Transfert hors UE avec garanties citées : à noter seulement.
    if (finding.ruleId === 'transfer-outside-eu' && facts.transferGuarantees) {
      id = 'outside-eu-framed';
      level = 'note';
    }
    // Suivi refusable dans un bandeau conforme sur la même page : à noter.
    if (finding.ruleId === 'cross-site-tracking' && refusableTracking) level = 'note';
    const sentence = finding.context ?? finding.quote;
    // Licence : abusive seulement si elle est vraiment large, et preuve à l'appui dans la citation
    // affichée ; « étendue » se juge sur toute la phrase (citation coupée d'une phrase longue).
    if (finding.ruleId === 'content-license-broad' && licenseBreadth(finding.quote, sentence) < 3) {
      const wide = licenseBreadth(sentence) >= 2;
      id = wide ? 'content-license-wide' : 'content-license-service';
      level = wide ? 'risky' : 'note';
    }
    // « À tout moment » sans « sans préavis » écrit : risqué, pas abusif.
    if (finding.ruleId === 'unilateral-change' && !EXPLICIT_NO_NOTICE.test(finding.quote)) {
      id = 'changes-anytime';
      level = 'risky';
    }
    if (finding.ruleId === 'unlimited-retention' && DEIDENTIFIED.test(sentence)) {
      id = 'kept-forever-anonymised';
      level = 'note';
    }
    reasons.push({ id, level, evidence: { quote: finding.quote, source: facts.url } });
  }
  return reasons;
}

// --- Verdict ------------------------------------------------------------------------------

export interface VerdictInput {
  banners: readonly BannerFacts[];
  docs: readonly DocFacts[];
}

/** Bandeau conforme : refus au premier niveau, sans asymétrie ni mur, sans pénalité annoncée. */
export function compliantBanner(facts: BannerFacts): boolean {
  return (
    facts.hasReject &&
    facts.asymmetries.length === 0 &&
    !facts.cookieWall &&
    facts.paidRefusal === null &&
    facts.penalty === null
  );
}

export function computeVerdict(input: VerdictInput): Verdict {
  const refusable = input.banners.length > 0 && input.banners.every(compliantBanner);
  const raw = [
    ...input.banners.flatMap(bannerReasons),
    ...input.docs.flatMap((doc) => docReasons(doc, refusable)),
  ];
  // Sans preuve citée, « abusif » redescend à « risqué ».
  for (const reason of raw) {
    if (reason.level === 'abusive' && (reason.evidence === null || reason.evidence.quote === '')) {
      reason.level = 'risky';
    }
  }
  // Une raison par motif (pas de doublon entre documents) : la plus grave, avec sa preuve.
  const byId = new Map<ReasonId, Reason>();
  for (const reason of raw) {
    const known = byId.get(reason.id);
    if (!known || levelRank(reason.level) > levelRank(known.level)) byId.set(reason.id, reason);
  }
  // Un même sujet n'apparaît qu'une fois, sous sa forme la plus grave.
  for (const [stronger, weaker] of SAME_SUBJECT) {
    if (byId.has(stronger)) for (const id of weaker) byId.delete(id);
  }
  const reasons = [...byId.values()].sort(
    (a, b) => levelRank(b.level) - levelRank(a.level) || order(a.id) - order(b.id),
  );
  const notable = reasons.filter((reason) => reason.level !== 'normal');
  const headline = notable[0] ?? null;
  return {
    level: headline?.level ?? 'normal',
    headline,
    reasons: notable,
    keywords: notable.slice(1, 4),
  };
}

/** Formes d'un même sujet, de la plus grave aux moins graves. */
const SAME_SUBJECT: readonly [ReasonId, readonly ReasonId[]][] = [
  ['outside-eu', ['outside-eu-framed']],
  ['content-license', ['content-license-wide', 'content-license-service']],
  ['content-license-wide', ['content-license-service']],
  ['unannounced-changes', ['changes-anytime']],
  ['kept-forever', ['kept-forever-anonymised']],
];

const ORDER: readonly ReasonId[] = [
  'banner-paid-refusal',
  'banner-no-refusal',
  'waived-remedies',
  'content-license',
  'kept-forever',
  'unannounced-changes',
  'data-sale',
  'cross-site-tracking',
  'outside-eu',
  'banner-hard-refusal',
  'banner-penalized-refusal',
  'ai-training',
  'content-license-wide',
  'changes-anytime',
  'banner-ads',
  'banner-partners',
  'partner-sharing',
  'outside-eu-framed',
  'content-license-service',
  'kept-forever-anonymised',
  'auto-renewal',
];

function order(id: ReasonId): number {
  return ORDER.indexOf(id);
}
