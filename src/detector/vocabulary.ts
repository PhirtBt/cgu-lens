/**
 * Vocabulaire juridique FR/EN utilisé par le détecteur.
 *
 * Les listes sont volontairement courtes et spécifiques : un mot comme « terms » seul ne suffit
 * jamais, c'est la combinaison pondérée des signaux qui décide (voir detect.ts).
 */
import type { LegalDocType } from '../shared/types';
import { rx } from '../analyzer/regex';

/** Ordre important : « conditions générales de vente » doit être reconnu avant « conditions générales ». */
export const DOC_TYPE_PATTERNS: readonly { type: LegalDocType; pattern: RegExp }[] = [
  {
    type: 'sales',
    pattern: rx(
      "\\b(?:conditions générales de vente|conditions de vente|CGV|CGA|conditions générales d['’]abonnement|terms of sale|conditions of sale|sales terms)\\b",
    ),
  },
  {
    type: 'privacy',
    pattern: rx(
      '\\b(?:politique de (?:confidentialité|protection des données|vie privée)|charte (?:de confidentialité|de protection des données|vie privée)|protection des données personnelles|données personnelles|vie privée|confidentialité|privacy (?:policy|notice|statement|center|centre)|data (?:protection|privacy) (?:policy|notice)|data policy|privacy)\\b',
    ),
  },
  {
    type: 'cookies',
    pattern: rx(
      '\\b(?:politique (?:de |relative aux |des )?cookies|gestion des cookies|cookie (?:policy|notice|statement)|cookies? et traceurs|cookies)\\b',
    ),
  },
  {
    type: 'legal-notice',
    pattern: rx(
      '\\b(?:mentions légales|informations légales|legal notice|legal information|imprint|impressum)\\b',
    ),
  },
  {
    type: 'terms',
    pattern: rx(
      "\\b(?:conditions générales d['’]utilisation|conditions générales|conditions d['’]utilisation|CGU|CGUV|termes et conditions|contrat d['’]utilisation|règlement d['’]utilisation|terms (?:of (?:service|use)|and conditions|& conditions)|user agreement|end[- ]user licen[cs]e agreement|EULA|terms)\\b",
    ),
  },
];

/** Segments d'URL typiques d'un document juridique (chemin, requête ou ancre). */
export const LEGAL_URL_PATTERNS: readonly { type: LegalDocType; pattern: RegExp }[] = [
  {
    type: 'sales',
    pattern:
      /(?:^|[/_.#?=-])(?:cgv|cga|conditions-generales-de-vente|terms-of-sale)(?:$|[/_.#?=&-])/i,
  },
  {
    type: 'privacy',
    pattern:
      /(?:^|[/_.#?=-])(?:privacy|privacy-policy|privacy-statement|confidentialite|politique-de-confidentialite|donnees-personnelles|vie-privee|vie-priv%C3%A9e|rgpd|gdpr|data-policy)(?:$|[/_.#?=&-])/i,
  },
  {
    type: 'cookies',
    pattern: /(?:^|[/_.#?=-])(?:cookies?|cookie-policy|politique-cookies)(?:$|[/_.#?=&-])/i,
  },
  {
    type: 'legal-notice',
    pattern:
      /(?:^|[/_.#?=-])(?:mentions-legales|mentions-l%C3%A9gales|legal-notice|imprint|impressum)(?:$|[/_.#?=&-])/i,
  },
  {
    type: 'terms',
    pattern:
      /(?:^|[/_.#?=-])(?:cgu|cguv|conditions-generales|conditions-d-utilisation|conditions-utilisation|terms|tos|terms-of-service|terms-of-use|terms-and-conditions|user-agreement|eula|legal|policies)(?:$|[/_.#?=&-])/i,
  },
];

/**
 * Termes juridiques dont la densité (occurrences pour 1 000 mots) distingue un document
 * juridique d'un article qui en parle.
 */
const LEGAL_TERMS_FR = [
  'présentes',
  'conditions générales',
  "conditions d['’]utilisation",
  'utilisateurs?',
  'données (?:à caractère )?personnelles',
  'traitements?',
  'finalités?',
  'responsable (?:du|de) traitement',
  'sous-traitants?',
  'durée de conservation',
  'RGPD',
  'CNIL',
  'consentement',
  'responsabilité',
  'résiliation',
  'résilier',
  'licence',
  'propriété intellectuelle',
  'droit applicable',
  'juridictions?',
  'tribunaux',
  'litiges?',
  'garanties?',
  'indemnisation',
  'abonnement',
  'souscription',
  'article \\d+',
  'clauses?',
  'stipulations?',
  'en vigueur',
  "s['’]engage",
  'vous acceptez',
  'tiers',
  "droits? (?:d[’']accès|de rectification|d[’']opposition|à l[’']effacement)",
  'cookies?',
  'traceurs?',
  'base légale',
  'intérêt légitime',
  'destinataires?',
  'conformément',
  'informatique et libertés',
  'collect(?:e|ons|ées?|és?)',
];

const LEGAL_TERMS_EN = [
  'these terms',
  'this agreement',
  'agreement',
  'hereby',
  'herein',
  'thereof',
  'shall',
  'liabilit(?:y|ies)',
  'liable',
  'warrant(?:y|ies)',
  'indemnif(?:y|ication)',
  'governing law',
  'jurisdiction',
  'arbitration',
  'personal (?:data|information)',
  'data controller',
  'processors?',
  'GDPR',
  'CCPA',
  'third part(?:y|ies)',
  'terminat(?:e|ion)',
  'licen[cs]e',
  'intellectual property',
  'retention',
  'you agree',
  'you acknowledge',
  'subscription',
  'disclos(?:e|ure)',
  'consent',
  'section \\d+',
  'provisions?',
  'cookies?',
  'we collect',
  'information (?:we collect|about you)',
  'opt[- ]out',
  '(?:legal|lawful) bases?',
  'legitimate interests?',
  'data subjects?',
  'controllers?',
  'pursuant to',
  'applicable law',
  'to the extent',
];

/** Une seule expression FR + EN (sans doublon) : un texte bilingue n'est pas compté deux fois. */
export const LEGAL_TERMS: RegExp = rx(
  `\\b(?:${[...new Set([...LEGAL_TERMS_FR, ...LEGAL_TERMS_EN])].join('|')})\\b`,
  'giu',
);

/** Titre de clause numérotée : « Article 3 », « 4.2 Responsabilité », « Section 7 », « § 2 ». */
export const NUMBERED_CLAUSE = rx(
  '^(?:(?:article|art\\.|section|clause|chapitre|titre|§)\\s*\\d+|\\d+(?:\\.\\d+)*[.)]?\\s+\\p{Lu}|[IVX]+[.)]\\s+\\p{Lu}|[A-Z][.)]\\s+\\p{Lu})',
);

/** Classes et identifiants typiques des bandeaux de consentement (contexte « banner »). */
export const CONSENT_CONTAINER_HINT =
  /cookie|consent|gdpr|rgpd|cmp|didomi|onetrust|optanon|axeptio|cookiebot|usercentrics|truste|trustarc|sp_message|sourcepoint|tarteaucitron|qc-cmp|quantcast/i;

/** Classes et identifiants typiques d'un pied de page. */
export const FOOTER_HINT = /footer|pied-de-page|site-info|colophon|bottom-bar/i;

/** Indices d'un article de blog ou d'actualité (signal négatif). */
export const BLOG_URL_HINT =
  /(?:^|\/)(?:blog|news|actualites?|articles?|posts?|stories|press|presse)(?:\/|$)/i;
