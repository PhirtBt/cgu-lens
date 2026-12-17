/**
 * Catalogue versionné des règles d'analyse (voir docs/RULES.md).
 *
 * Chaque règle contient des motifs FR et EN, une gravité, un libellé et une explication en
 * français (et en anglais pour l'i18n), des contre-signaux et un comportement face à la négation.
 * Toute modification de motif ou de gravité impose d'incrémenter `CATALOG_VERSION`.
 */
import type { Severity } from '../shared/types';
import { rx, rxCase } from './regex';

export const CATALOG_VERSION = '1.1.0';

export interface PatternSet {
  /** Toutes ces expressions doivent être présentes dans la phrase. */
  all?: readonly RegExp[];
  /** Au moins une doit être présente ; la première trouvée sert d'ancre (négation, citation). */
  any: readonly RegExp[];
  /** Aucune ne doit être présente dans la phrase : son objet sort du champ de la règle. */
  none?: readonly RegExp[];
}

export type NegationMode =
  /** Une négation devant l'ancre annule le point (et peut produire un point vert). */
  | 'negatable'
  /** La négation fait partie du sens de la clause (« vous ne pourrez pas agir en groupe »). */
  | 'insensitive';

export interface Rule {
  id: string;
  severity: Severity;
  label: string;
  explanation: string;
  labelEn: string;
  explanationEn: string;
  patterns: { fr: readonly PatternSet[]; en: readonly PatternSet[] };
  /** Si l'un d'eux est présent (dans la phrase ou la suivante), la règle ne s'applique pas. */
  counterSignals?: { fr: readonly RegExp[]; en: readonly RegExp[] };
  negation: NegationMode;
  /** Règle verte produite quand l'ancre est niée sans exception (« nous ne vendons pas… »). */
  negatedGreenRuleId?: string;
  /** Si l'une de ces règles s'est déclenchée sur la même phrase, celle-ci est ignorée. */
  suppressedBy?: readonly string[];
  /**
   * Règle décrivant une pratique du service : ignorée quand la phrase est une interdiction faite à
   * l'utilisateur (« You may not … for the purpose of selling personal information »).
   */
  skipOnUserProhibition?: boolean;
}

/** Début de phrase qui interdit quelque chose à l'utilisateur. */
export const USER_PROHIBITION: { fr: RegExp; en: RegExp } = {
  en: rx(
    '^\\W*(?:\\w+\\W+){0,3}?(?:you (?:may|must|shall|will|can) not|you (?:may|must|shall) never|you agree not to|you (?:are|will) not (?:be )?(?:allowed|permitted|authori[sz]ed) to|it is (?:strictly )?prohibited)\\b',
  ),
  fr: rx(
    '^\\W*(?:\\w+\\W+){0,3}?(?:vous ne (?:pouvez|devez|pourrez|devrez|êtes) (?:pas|en aucun cas|jamais)|vous vous (?:engagez|obligez) à ne (?:pas|jamais)|vous vous interdisez|il (?:vous )?est (?:strictement |formellement )?interdit)\\b',
  ),
};

// Fragments réutilisés --------------------------------------------------------------------

const EN_PERSONAL_DATA =
  '\\b(?:personal (?:data|information)|your (?:personal )?(?:data|information)|user data|(?:data|information) (?:about|from|of) (?:you|users)|information (?:that )?we collect|customer (?:data|information))\\b';
const FR_PERSONAL_DATA =
  '\\b(?:données(?: à caractère)? personnelles|vos données|vos informations|informations personnelles|données (?:vous concernant|des (?:utilisateurs|membres|clients)|collectées)|Données Personnelles)\\b';

/**
 * Licence sur des suggestions ou retours volontaires (« Feedback ») et non sur ce que vous publiez :
 * terme défini « (collectively, “Feedback”) » ou licence dont l'objet est « the Feedback ».
 */
const EN_FEEDBACK_VERB =
  '(?:commercially |otherwise )?(?:implement|use|modify|exploit|incorporate|disclose|reproduce|distribute|publish|display|adapt|sublicense|copy|commerciali[sz]e)';
const EN_FEEDBACK_LICENSE: readonly RegExp[] = [
  rx('\\((?:collectively,? )?(?:the )?[“"‘\']?feedback[”"’\']?\\)'),
  rx(
    `\\blicen[cs]e to ${EN_FEEDBACK_VERB}(?:(?:,|,? and(?:/or)?|,? or) ${EN_FEEDBACK_VERB}){0,10} (?:the|such|any|your|all) (?:feedback|suggestions?|ideas)\\b`,
  ),
];

// Catalogue -------------------------------------------------------------------------------

export const RULES: readonly Rule[] = [
  // 🔴 Grave -----------------------------------------------------------------------------
  {
    id: 'content-license-broad',
    severity: 'red',
    label: 'Licence très large sur vos contenus',
    explanation:
      'Vous accordez au service des droits étendus (mondiaux, perpétuels, cessibles ou sous-licenciables) sur ce que vous publiez ou envoyez.',
    labelEn: 'Very broad licence on your content',
    explanationEn:
      'You grant the service extensive rights (worldwide, perpetual, transferable or sublicensable) over what you post or send.',
    patterns: {
      en: [
        {
          all: [
            rx(
              '\\b(?:you (?:hereby )?(?:grant|give|assign|transfer)|grant(?:s|ing)? (?:to )?us|you (?:hereby )?(?:agree|consent) to grant|(?:you )?(?:acknowledge and )?agree that [\\w.,& -]{1,40} (?:will|shall) have (?:a|an|the)|by (?:posting|submitting|uploading|sharing)\\b[^.]{0,80}\\bgrant)\\b',
            ),
          ],
          any: [
            rx('\\bworld-?wide\\b'),
            rx('\\bperpetual\\b'),
            rx('\\birrevocable\\b'),
            rx('\\bsub-?licens\\w*'),
            rx('\\btransferable\\b'),
          ],
          none: EN_FEEDBACK_LICENSE,
        },
        {
          any: [
            rx(
              '\\b(?:assign|transfer)s? (?:to us )?(?:all )?(?:right, title and interest|ownership)\\b',
            ),
          ],
          none: EN_FEEDBACK_LICENSE,
        },
      ],
      fr: [
        {
          all: [
            rx(
              "\\b(?:vous (?:nous )?(?:concédez|accordez|cédez|consentez|octroyez|conférez)|vous (?:acceptez|consentez) (?:de|à) (?:nous )?(?:concéder|céder|accorder)|(?:l['’]utilisateur|le membre|le client) (?:concède|accorde|cède|consent)|cession (?:gratuite |à titre gratuit )?(?:de vos |des )droits)\\b",
            ),
          ],
          any: [
            rx('\\bmondiale?\\b'),
            rx('\\b(?:pour le )?monde entier\\b'),
            rx('\\bperpétuel(?:le)?\\b'),
            rx('\\birrévocable\\b'),
            rx('\\bsous-licenc\\w*'),
            rx('\\bcessible\\b'),
            rx('\\btransférable\\b'),
            rx('\\bpour toute la durée (?:légale )?de protection\\b'),
          ],
        },
      ],
    },
    negation: 'negatable',
  },
  {
    id: 'data-sale-sharing',
    skipOnUserProhibition: true,
    severity: 'red',
    label: 'Revente ou partage de vos données',
    explanation:
      'Le texte prévoit de vendre vos données ou de les transmettre à des tiers pour leurs propres usages (publicité, marketing).',
    labelEn: 'Sale or sharing of your data',
    explanationEn:
      'The text allows selling your data or passing it to third parties for their own purposes (advertising, marketing).',
    patterns: {
      en: [
        {
          all: [rx(EN_PERSONAL_DATA)],
          any: [
            rx('\\b(?:sell|sells|selling|sold|rent|rents|renting|trade|trades|monetiz\\w*)\\b'),
            rx('["“](?:sale|sell|selling|sold)["”]'),
            rx('\\bsales? of (?:your )?(?:personal )?(?:data|information)\\b'),
          ],
        },
        {
          all: [
            rx(
              '\\b(?:share|shares|sharing|shared|disclose|discloses|disclosed|provide|transfer|make available)\\b',
            ),
            rx(
              '\\b(?:third part(?:y|ies)|advertisers?|advertising partners|data brokers?|marketing partners)\\b',
            ),
          ],
          any: [
            rx(
              '\\b(?:for their own (?:purposes|marketing|use|advertising)|(?:their|its) own (?:marketing|advertising|commercial) purposes|for (?:advertising|marketing) purposes|data brokers?)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          all: [rx(FR_PERSONAL_DATA)],
          any: [
            rx(
              '\\b(?:vend(?:re|ons|ent|u|ues|us|ra|rons)?|revend\\w*|vente (?:de|des)|lou(?:er|ons)|commercialis\\w*|monnay\\w*|monétis\\w*)\\b',
            ),
          ],
        },
        {
          all: [
            rx(
              '\\b(?:partag\\w*|communiqu\\w*|transm\\w*|divulg\\w*|céd\\w*|mett\\w* à (?:la )?disposition)\\b',
            ),
            rx('\\b(?:tiers|annonceurs?|partenaires publicitaires|courtiers en données)\\b'),
          ],
          any: [
            rx(
              '\\b(?:à des fins (?:publicitaires|commerciales|de prospection|marketing)|pour (?:leurs? )?propres? (?:fins|finalités|usages?|besoins)|prospection commerciale|courtiers en données)\\b',
            ),
          ],
        },
      ],
    },
    counterSignals: {
      en: [
        rx(
          '\\b(?:merger|acquisition|bankruptcy|reorgani[sz]ation|sale of (?:all|some|substantially|a portion|assets|the company|our business))\\b',
        ),
        // Intitulé du lien imposé par la loi californienne : ni un engagement ni un aveu.
        rx('\\bdo not sell (?:or share )?my (?:personal )?(?:information|data)\\b'),
      ],
      fr: [
        rx(
          "\\b(?:fusion|acquisition|restructuration|cession (?:de (?:tout ou partie|l['’]activité|ses actifs)|d['’]actifs))\\b",
        ),
      ],
    },
    negation: 'negatable',
    negatedGreenRuleId: 'no-data-sale',
  },
  {
    id: 'cross-site-tracking',
    skipOnUserProhibition: true,
    severity: 'red',
    label: 'Suivi publicitaire sur d’autres sites',
    explanation:
      'Vos activités peuvent être suivies sur d’autres sites, applications ou appareils pour vous montrer de la publicité ciblée.',
    labelEn: 'Advertising tracking across sites',
    explanationEn:
      'Your activity may be tracked across other sites, apps or devices to show you targeted advertising.',
    patterns: {
      en: [
        {
          all: [
            rx(
              '\\b(?:advertis\\w*|ads|marketing|track\\w*|cookies?|pixels?|beacons?|retarget\\w*)\\b',
            ),
          ],
          any: [
            rx('\\binterest-based (?:ads|advertising)\\b'),
            // « cross-site request forgery » (CSRF) et « cross-site scripting » (XSS) sont des
            // attaques dont le texte explique se protéger : rien à voir avec du pistage.
            rx('\\bcross-(?:site|device|context)\\b(?! (?:request forgery|scripting)\\b)'),
            rx(
              '\\bacross (?:different |other |third-party |multiple )?(?:websites|sites|apps|applications|devices|platforms)\\b',
            ),
            rx(
              '\\b(?:on|to) (?:other|third-party|third party) (?:websites|sites|apps|platforms)\\b',
            ),
            rx(
              '\\b(?:visits? to|activit(?:y|ies) on|browsing on) (?:\\w+ ){0,5}other (?:websites|sites|apps)\\b',
            ),
            rx('\\bother sites on the Internet\\b'),
            rx('\\boff-?(?:site|platform) (?:activit\\w*|behavio\\w*|data)\\b'),
            rx('\\bretarget\\w*\\b'),
            rx('\\bthird[- ]party (?:advertising|ad|marketing|tracking|targeting) cookies\\b'),
            rx(
              '\\b(?:collect|obtain|receiv|gather)\\w* (?:\\w+ ){0,6}from (?:other|third[- ]party) (?:sources|companies|websites)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          all: [
            rx(
              '\\b(?:cookies?|traceurs?|pixels?|balises|publicit\\w*|ciblage|suivi|annonceurs?|identifiants?)\\b',
            ),
          ],
          any: [
            rx("\\bpublicités? (?:\\w+ ){0,3}basées? sur (?:vos )?centres d['’]intérêt\\b"),
            rx('\\breciblage\\b'),
            rx(
              "\\b(?:sur|à travers|entre|via) (?:d['’]autres|différents|plusieurs) (?:sites|applications|appareils|plateformes)\\b",
            ),
            rx('\\b(?:sites|plateformes|applications) (?:web |internet )?(?:de )?tiers\\b'),
            rx('\\b(?:sur|dans) (?:ceux|celles) (?:de|des) tiers\\b'),
            rx('\\bmulti-?(?:appareils|supports|sites)\\b'),
            rx('\\bsuivi (?:de votre navigation|publicitaire|inter-?sites)\\b'),
            rx(
              '\\b(?:en dehors|hors) de (?:notre|nos) (?:site|sites|plateforme|services|applications)\\b',
            ),
            rx(
              "\\b(?:collect|obten|obtien|recev|reçoi|recueill)\\w* (?:\\w+ ){0,6}(?:depuis|auprès) d['’]autres sources\\b",
            ),
          ],
        },
      ],
    },
    // Avertissement sur les liens vers d'autres sites (« liens hypertextes renvoyant vers des
    // sites Internet tiers ») : rien à voir avec du pistage.
    counterSignals: {
      en: [
        rx('\\bhyper-?links?\\b'),
        rx('\\blinks? to (?:other|third[- ]party|external) (?:websites|sites)\\b'),
      ],
      fr: [rx('\\bliens? (?:hypertextes?|externes?)\\b'), rx('\\bhyperliens?\\b')],
    },
    negation: 'negatable',
    negatedGreenRuleId: 'no-ad-tracking',
  },
  {
    id: 'ai-training',
    skipOnUserProhibition: true,
    severity: 'red',
    label: 'Entraînement d’IA sur vos contenus',
    explanation:
      'Vos contenus ou données peuvent servir à entraîner ou améliorer des modèles d’intelligence artificielle.',
    labelEn: 'AI training on your content',
    explanationEn:
      'Your content or data may be used to train or improve artificial intelligence models.',
    patterns: {
      en: [
        {
          all: [
            rx('\\b(?:train|trains|training|trained|fine-tun\\w*|improve|develop|build)\\b'),
            rx(
              '\\b(?:content|data|information|inputs?|outputs?|prompts?|conversations?|posts?|works?|materials?)\\b',
            ),
          ],
          any: [
            rx(
              '\\b(?:machine learning|artificial intelligence|neural networks?|large language models?|language models?|foundation models?|generative models?)\\b',
            ),
            rxCase('\\b(?:AI|A\\.I\\.)\\b'),
          ],
        },
      ],
      fr: [
        {
          all: [
            rx(
              '\\b(?:entraîn\\w*|entrain\\w*|apprentissage|amélior\\w*|développ\\w*|perfectionn\\w*)\\b',
            ),
            rx(
              "\\b(?:vos|votre|vos propres|les|des|du|leurs?|ces|ses|tout|tous les|l['’]ensemble des) (?:contenus?|données|informations|publications?|messages|œuvres?|créations?)\\b",
            ),
          ],
          any: [
            rx(
              "\\b(?:intelligence artificielle|apprentissage automatique|machine learning|réseaux de neurones|modèles? (?:d['’]IA|d['’]intelligence artificielle|de langage|d['’]apprentissage|algorithmiques))\\b",
            ),
            rxCase('\\bIA\\b'),
          ],
        },
      ],
    },
    counterSignals: {
      en: [
        rx(
          '\\b(?:you (?:may|must|shall|will) not|you agree not to|is prohibited|are prohibited|not permitted|without (?:our|the) (?:prior )?(?:written )?(?:consent|permission|authori[sz]ation))\\b',
        ),
      ],
      fr: [
        rx(
          "\\b(?:interdit\\w*|vous (?:ne )?(?:pouvez|devez|devrez|pourrez) pas|vous vous interdisez|il est interdit|n['’](?:êtes|est) pas autorisé\\w*|sans (?:l['’])?autorisation)\\b",
        ),
      ],
    },
    negation: 'negatable',
    negatedGreenRuleId: 'no-ai-training',
  },
  {
    id: 'mandatory-arbitration',
    severity: 'red',
    label: 'Arbitrage obligatoire',
    explanation:
      'Les litiges doivent passer par un arbitrage privé au lieu d’un tribunal, ce qui limite vos recours.',
    labelEn: 'Mandatory arbitration',
    explanationEn:
      'Disputes must go through private arbitration instead of a court, which limits your remedies.',
    patterns: {
      en: [
        {
          any: [
            rx('\\bbinding (?:individual )?arbitration\\b'),
            rx(
              '\\b(?:resolved|settled|decided|determined) (?:exclusively |solely |only )?(?:by|through|in) (?:final and binding |binding |individual )?arbitration\\b',
            ),
            rx('\\bagree to arbitrate\\b'),
            rx('\\barbitration agreement\\b'),
            rx('\\bmandatory arbitration\\b'),
            rx('\\bsubmit (?:any |all )?(?:disputes?|claims?) to (?:binding )?arbitration\\b'),
            rx('\\bno judge or jury\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              '\\barbitrage (?:obligatoires?|contraignante?s?|exclusife?s?|définitive?s?|individuel(?:le)?s?)\\b',
            ),
            rx('\\bpas de juge (?:ni|ou) de jury\\b'),
            rx(
              "\\b(?:soumis|soumettre|recours|résolu|tranché|réglé)\\w* (?:\\w+ ){0,3}(?:à|par) (?:l['’]|un |une )?(?:arbitrage|arbitre|procédure arbitrale)\\b",
            ),
            rx("\\bclause (?:compromissoire|d['’]arbitrage)\\b"),
            rx("\\bconvention d['’]arbitrage\\b"),
          ],
        },
      ],
    },
    counterSignals: {
      en: [
        rx(
          "\\b(?:does not|shall not|will not|doesn't) apply\\b[^.]{0,80}\\b(?:EU|EEA|European|United Kingdom|UK|Switzerland|outside (?:of )?the United States)\\b",
        ),
      ],
      fr: [
        rx(
          "\\bne s['’]applique pas\\b[^.]{0,80}\\b(?:UE|Union européenne|EEE|France|consommateurs européens)\\b",
        ),
      ],
    },
    negation: 'insensitive',
  },
  {
    id: 'class-action-waiver',
    severity: 'red',
    label: 'Renonciation aux actions collectives',
    explanation:
      'Vous renoncez à agir en justice avec d’autres utilisateurs (action de groupe) : chacun doit agir seul.',
    labelEn: 'Class action waiver',
    explanationEn: 'You give up joining a class action with other users: everyone must act alone.',
    patterns: {
      en: [
        {
          any: [
            rx('\\bclass[- ]action waiver\\b'),
            rx(
              '\\bwaive\\w* (?:\\w+ ){0,6}(?:class|collective|representative) (?:action|proceeding|arbitration|claims?)\\b',
            ),
            rx(
              '\\b(?:class|collective|representative) (?:action|proceeding|arbitration|claim)s?\\b[^.]{0,100}\\b(?:waive\\w*|not (?:be )?(?:permitted|allowed|available)|may not|will not|cannot|only on an individual basis)\\b',
            ),
            rx('\\bonly (?:on )?an individual basis\\b'),
            rx('\\bnot (?:as )?a (?:plaintiff or )?class member\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              '\\brenonc\\w* (?:\\w+ ){0,6}(?:actions? (?:collectives?|de groupe)|recours collectifs?)\\b',
            ),
            rx(
              '\\b(?:actions? (?:collectives?|de groupe)|recours collectifs?)\\b[^.]{0,100}\\b(?:exclu\\w*|interdit\\w*|renonc\\w*|ne (?:pourrez|pouvez|peut|pourra) pas|pas autorisé\\w*)\\b',
            ),
            rx('\\b(?:à titre|sur une base) individuel(?:le)? uniquement\\b'),
            rx('\\buniquement (?:à titre )?individuel(?:lement)?\\b'),
            rx('\\buniquement en (?:votre|leur|sa) qualité individuelle\\b'),
            rx("\\bnon en tant que (?:\\w+ ){0,3}membre d['’]un groupe\\b"),
          ],
        },
      ],
    },
    negation: 'insensitive',
  },
  {
    id: 'unilateral-change',
    severity: 'red',
    label: 'Modification unilatérale sans préavis',
    explanation:
      'Le service peut changer ces conditions quand il le veut, sans vous prévenir à l’avance.',
    labelEn: 'Unilateral changes without notice',
    explanationEn:
      'The service can change these terms whenever it wants, without telling you in advance.',
    patterns: {
      en: [
        {
          all: [
            rx('\\b(?:modif\\w*|chang\\w*|amend\\w*|updat\\w*|revis\\w*|replac\\w*)\\b'),
            rx(
              '\\b(?:these terms|this agreement|the terms|this (?:privacy )?policy|terms of (?:service|use)|the agreement|these conditions|this statement|this notice)\\b',
            ),
          ],
          any: [
            rx(
              '\\bwithout (?:any )?(?:prior |advance |further )?(?:notice|notification|notifying you|informing you)\\b',
            ),
            rx('\\bat any time\\b'),
            rx('\\b(?:in|at) (?:our|its) (?:sole |absolute )?discretion\\b'),
            rx(
              '\\bcontinued (?:use|access|usage)\\b[^.]{0,80}\\b(?:constitutes?|means|signifies|indicates|(?:will be |is )?deemed)\\b[^.]{0,40}\\b(?:acceptance|agreement|consent|accept\\w*|agree\\w*)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          all: [
            rx(
              '\\b(?:modifi\\w*|chang\\w*|mettre à jour|mises? à jour|révis\\w*|amend\\w*|faire évoluer)\\b',
            ),
            rx('\\b(?:présentes|conditions|CGU|CGV|CGA|CGUV|politique|charte)\\b'),
          ],
          any: [
            rx(
              '\\bsans (?:aucun )?(?:préavis|notification|avertissement|information préalable|vous (?:en )?(?:informer|avertir|prévenir))\\b',
            ),
            rx('\\bà tout moment\\b'),
            rx('\\b(?:à|selon) (?:sa|notre) (?:seule |entière |libre )?discrétion\\b'),
            rx('\\bunilatéralement\\b'),
            rx(
              "\\b(?:poursuite|continuation) de (?:l['’]utilisation|votre utilisation|l['’]usage|la navigation)\\b[^.]{0,80}\\b(?:vaut|valent|vaudra|constitue|emporte|signifie|implique)\\b[^.]{0,40}\\b(?:acceptation|accord|consentement)\\b",
            ),
          ],
        },
      ],
    },
    counterSignals: {
      en: [
        rx(
          "\\b(?:we will|we'll|we shall|we are going to) (?:\\w+ ){0,3}(?:notify|inform|tell|email|provide (?:you )?(?:with )?(?:\\w+ )?notice)\\b",
        ),
        rx("\\b\\d+ days[’']? (?:prior |advance )?(?:written )?notice\\b"),
        rx('(?<!\\bwithout (?:any )?)\\b(?:prior|advance|reasonable) notice\\b'),
        rx(
          '\\b(?:will|shall) (?:\\w+ ){0,3}(?:notify|inform|email) (?:you|users|members|each member|customers)\\b',
        ),
        rx(
          '\\b(?:\\d+|one|two|three|fourteen|fifteen|thirty)(?: \\(\\d+\\))? (?:days?|weeks?|months?) (?:before|in advance|prior to)\\b',
        ),
      ],
      fr: [
        rx(
          '\\bnous vous (?:en )?(?:informerons|notifierons|préviendrons|avertirons|informons|adresserons)\\b',
        ),
        // Le service à la troisième personne : « Deezer informera chaque membre… ».
        rx('\\b(?:en )?(?:informera|notifiera|préviendra|avertira|informeront|notifieront)\\b'),
        rx(
          "\\b(?:\\d+|un|une|deux|trois|quinze|trente)(?: \\(\\d+\\))? (?:jours?|semaines?|mois) (?:avant|à l['’]avance|au moins avant)\\b",
        ),
        rx(
          '\\b(?:vous )?(?:serez|sera|seront) (?:\\w+ ){0,2}(?:informé|notifié|averti|prévenu)e?s?\\b',
        ),
        rx(
          '\\b(?:notifiée?s?|communiquée?s?) (?:\\w+ ){0,4}avant (?:son|leur) entrée en vigueur\\b',
        ),
        rx("\\bpréavis (?:de|d['’]au moins|raisonnable|minimum)\\b"),
        rx("\\b\\d+ jours (?:avant|à l['’]avance)\\b"),
      ],
    },
    negation: 'negatable',
  },
  {
    id: 'auto-renewal',
    severity: 'red',
    label: 'Reconduction automatique',
    explanation:
      'L’abonnement ou le contrat se renouvelle tout seul et continue d’être facturé tant que vous ne le résiliez pas.',
    labelEn: 'Automatic renewal',
    explanationEn: 'The subscription renews by itself and keeps being billed until you cancel it.',
    patterns: {
      en: [
        {
          any: [
            rx('\\bautomatic(?:ally)? renew\\w*\\b'),
            rx('\\bauto-?renew\\w*\\b'),
            rx('\\brenews? automatically\\b'),
            rx(
              '\\b(?:will|shall) (?:automatically )?(?:renew|continue) (?:\\w+ ){0,5}until (?:you )?cancel\\w*\\b',
            ),
            rx('\\brecurring (?:billing|charges?|payments?|subscription fees?)\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx('\\breconduction (?:tacite|automatique)\\b'),
            rx('\\btacite(?:ment)? reconduction\\b'),
            rx(
              '\\b(?:renouvel|reconduit|reconduite|prolongé)\\w* (?:\\w+ ){0,3}(?:automatiquement|tacitement|de plein droit)\\b',
            ),
            rx(
              '\\b(?:automatiquement|tacitement|de plein droit) (?:\\w+ ){0,3}(?:renouvel|reconduit|reconduite|prolongé)\\w*\\b',
            ),
            rx('\\brenouvellement automatique\\b'),
          ],
        },
      ],
    },
    negation: 'negatable',
  },
  {
    id: 'unlimited-retention',
    skipOnUserProhibition: true,
    severity: 'red',
    label: 'Conservation illimitée des données',
    explanation:
      'Vos données peuvent être gardées sans limite de durée, ou même après la suppression de votre compte.',
    labelEn: 'Unlimited data retention',
    explanationEn:
      'Your data may be kept with no time limit, or even after your account is deleted.',
    patterns: {
      en: [
        {
          any: [
            rx(
              '\\b(?:retain|keep|store|preserve|hold)\\w* (?:\\w+ ){0,8}(?:indefinitely|permanently|forever|for an (?:unlimited|indefinite) (?:period|time|duration))\\b',
            ),
            rx(
              '\\bas long as (?:we|it) (?:deem|consider|determine|believe)s? (?:it )?(?:necessary|appropriate|useful)\\b',
            ),
            rx(
              '\\b(?:retain|keep|store)\\w* (?:\\w+ ){0,10}even after (?:you )?(?:delete|close|terminate|deactivate|cancel)\\w*\\b',
            ),
            rx('\\bno (?:fixed |specific )?retention (?:period|limit)\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              '\\b(?:conserv|stock|gard)\\w* (?:\\w+ ){0,8}(?:indéfiniment|sans limitation de durée|sans limite de (?:durée|temps)|pour une durée (?:illimitée|indéterminée)|de (?:manière|façon) (?:permanente|illimitée)|à vie)\\b',
            ),
            rx(
              '\\baussi longtemps que (?:nous|il|elle|la société) (?:le )?(?:jug\\w*|estim\\w*|consid\\w*) (?:nécessaire|utile|opportun)\\b',
            ),
            rx(
              '\\b(?:conserv|stock)\\w* (?:\\w+ ){0,10}même après (?:la )?(?:suppression|clôture|fermeture|résiliation|désinscription)\\b',
            ),
            rx('\\bdurée de conservation (?:illimitée|indéterminée)\\b'),
          ],
        },
      ],
    },
    negation: 'negatable',
  },
  {
    id: 'transfer-outside-eu',
    skipOnUserProhibition: true,
    severity: 'red',
    label: 'Transfert de données hors de l’UE',
    explanation:
      'Vos données peuvent être envoyées dans des pays hors de l’Union européenne, où la protection peut être moindre.',
    labelEn: 'Data transfer outside the EU',
    explanationEn:
      'Your data may be sent to countries outside the European Union, where protection may be weaker.',
    patterns: {
      en: [
        {
          any: [
            rx(
              '\\b(?:transfer|store|process|host|access)\\w*\\b[^.;]{0,100}?\\b(?:outside (?:of )?(?:the )?(?:EU|EEA|European (?:Union|Economic Area)|UK|United Kingdom|Switzerland|your (?:country|jurisdiction))|(?:to|in) (?:the )?(?:United States|U\\.S\\.|USA|third countries|other countries|countries outside))\\b',
            ),
            rx('\\binternational (?:data )?transfers?\\b'),
            rx('\\b(?:transfer|share|store|process)\\w* (?:\\w+ ){0,8}internationally\\b'),
            rx(
              '\\bcountries (?:that|which) (?:may )?(?:not )?(?:have|provide) (?:the same|equivalent|adequate|different)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\b(?:transf[eé]r|héberg|stock|trait)\\w* (?:\\w+ ){0,10}(?:(?:hors|en dehors) (?:de l['’])?(?:UE|Union [ée]uropéenne|EEE|Espace économique européen))\\b",
            ),
            rx(
              '\\b(?:transf[eé]r|héberg|stock|trait)\\w* (?:\\w+ ){0,10}(?:vers|aux|dans) (?:des |les |un |une )?(?:pays tiers|États-Unis|Etats-Unis|pays situés (?:hors|en dehors))\\b',
            ),
            rx(
              "\\b(?:partag|transf[eé]r|transm|héberg|stock|trait)\\w* (?:\\w+ ){0,8}(?:à l['’]échelle internationale|à l['’]international|dans d['’]autres pays|dans plusieurs pays)\\b",
            ),
            rx('\\btransferts? (?:internationaux|de données (?:vers|hors|en dehors))\\b'),
            rx(
              "\\b(?:hors|en dehors) de l['’](?:UE|Union [ée]uropéenne|EEE|Espace économique européen)\\b",
            ),
          ],
        },
      ],
    },
    negation: 'negatable',
    negatedGreenRuleId: 'data-stays-in-eu',
  },

  // 🟠 À surveiller -----------------------------------------------------------------------
  {
    id: 'liability-limitation',
    severity: 'orange',
    label: 'Responsabilité limitée ou exclue',
    explanation:
      'Le service limite ou exclut sa responsabilité en cas de problème, de perte de données ou de dommage.',
    labelEn: 'Limited or excluded liability',
    explanationEn:
      'The service limits or excludes its liability for problems, data loss or damages.',
    patterns: {
      en: [
        {
          any: [
            rx('\\blimitation of liability\\b'),
            rx('\\b(?:shall|will|cannot and will) not be (?:held )?(?:liable|responsible)\\b'),
            rx('\\bin no event (?:shall|will)\\b'),
            rx(
              '\\b(?:disclaim|disclaims|exclude|excludes)\\w* (?:\\w+ ){0,3}(?:all |any )?(?:warrant\\w*|liabilit\\w*)\\b',
            ),
            rx('\\bprovided (?:on an )?["“]?as[ -]is["”]?'),
            rx('["“]as[ -]is[,"”]'),
            rx('\\bwithout (?:any )?warrant(?:y|ies) of any kind\\b'),
            rx('\\bmaximum (?:aggregate )?liability\\b'),
            rx('\\bliability (?:is |shall be |will be )?limited\\b'),
            rx('\\bnot (?:be )?liable (?:to you )?for\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx('\\blimitation de (?:notre |sa )?responsabilité\\b'),
            rx(
              "\\b(?:ne (?:saurait|pourra|peut|sera|pourrait)|n['’](?:est|engage)) (?:\\w+ ){0,4}(?:être )?(?:tenue?s? (?:pour )?responsables?|engag\\w* (?:sa|notre) responsabilité|responsables?)\\b",
            ),
            rx(
              '\\b(?:décline|exclut|exclure|déclinons|excluons) (?:\\w+ ){0,3}(?:toute )?responsabilité\\b',
            ),
            rx('\\b(?:fourni|proposé|mis à disposition)\\w* [«"“]?\\s?en l[\'’]état\\b'),
            rx('\\bresponsabilité (?:\\w+ ){0,3}(?:est |sera )?limitée\\b'),
            rx(
              "\\bsans (?:aucune )?garantie (?:d['’]aucune sorte|de quelque (?:nature|sorte) que ce soit)\\b",
            ),
          ],
        },
      ],
    },
    negation: 'insensitive',
  },
  {
    id: 'termination-discretion',
    severity: 'orange',
    label: 'Résiliation à la discrétion du service',
    explanation:
      'Le service peut suspendre ou fermer votre compte quand il le décide, parfois sans motif ni préavis.',
    labelEn: 'Termination at the service’s discretion',
    explanationEn:
      'The service can suspend or close your account whenever it decides, sometimes without reason or notice.',
    patterns: {
      en: [
        {
          all: [
            rxCase(
              '\\b(?:[Ww]e|[Tt]he (?:[Cc]ompany|[Ss]ervice|[Pp]rovider)|(?!You\\b)[A-Z][\\w&.-]+) (?:\\w+ ){0,3}(?:may|can|reserves? the right to|has the right to|have the right to|is entitled to)\\b|\\breserves? the right\\b',
            ),
            rx(
              '\\b(?:terminate|suspend|disable|deactivate|close|delete|remove|restrict|block|refuse)\\w*\\b',
            ),
            rx(
              '\\b(?:your (?:account|access|use|subscription|membership)|access to (?:all or any part of )?the (?:service|services|site|website)|service to anyone)\\b',
            ),
          ],
          any: [
            rx('\\bat any time\\b'),
            rx('\\b(?:in|at) (?:our|its) (?:sole |absolute )?discretion\\b'),
            rx('\\bfor any (?:reason|or no reason)\\b'),
            rx('\\bwithout (?:prior )?(?:notice|cause|reason|liability)\\b'),
            rx('\\bwith or without (?:cause|notice)\\b'),
          ],
        },
      ],
      fr: [
        {
          all: [
            rx(
              '\\b(?:nous (?:nous réservons|pouvons|pourrons|sommes en droit)|se réserve|pourra|peut|pourront)\\b',
            ),
            rx(
              '\\b(?:résili\\w*|suspend\\w*|supprim\\w*|désactiv\\w*|ferm\\w*|clôtur\\w*|bloqu\\w*|restreind\\w*|limiter|interromp\\w*|arrêter|cesser|mettre fin)\\b',
            ),
            rx(
              "\\b(?:(?:votre|le|son) (?:compte|accès|abonnement|utilisation)|l['’]accès|(?:aux|les|des|vos) comptes?|(?:un|le|les|des|l['’]ensemble des) services?|(?:les )?présentes (?:CGUV|CGU|CGV|conditions))\\b",
            ),
          ],
          any: [
            rx('\\bà tout moment\\b'),
            rx('\\b(?:à|selon) (?:sa|notre) (?:seule |entière |libre )?discrétion\\b'),
            rx('\\bpour quelque (?:raison|motif) que ce soit\\b'),
            rx('\\bsans (?:préavis|motif|justification|raison|indemnité)\\b'),
            rx('\\bimmédiatement et sans préavis\\b'),
            rx('\\bunilatéralement\\b'),
          ],
        },
      ],
    },
    counterSignals: {
      en: [rx('^\\s*you (?:may|can) (?:\\w+ ){0,3}(?:terminate|cancel|close|delete|stop)\\b')],
      fr: [
        rx(
          "\\b(?:vous (?:pouvez|pourrez)|(?:l['’]|le |la )(?:utilisat(?:eur|rice)|abonnée?|membre|cliente?|consommat(?:eur|rice))s? (?:peut|pourra|peuvent|pourront|a la (?:possibilité|faculté) de))\\b[^.]{0,60}\\b(?:résili|supprim|clôtur|ferm|mettre fin)\\w*",
        ),
      ],
    },
    negation: 'insensitive',
  },
  {
    id: 'partner-sharing',
    skipOnUserProhibition: true,
    severity: 'orange',
    label: 'Partage avec des « partenaires »',
    explanation:
      'Vos données peuvent être partagées avec des partenaires, filiales ou tiers dont la liste n’est pas toujours précisée.',
    labelEn: 'Sharing with “partners”',
    explanationEn:
      'Your data may be shared with partners, affiliates or third parties that are not always named.',
    patterns: {
      en: [
        {
          all: [
            rx(
              '\\b(?:shar\\w*|disclos\\w*|transfer\\w*|transmit\\w*|provid\\w* (?:\\w+ ){0,4}(?:data|information))\\b',
            ),
            rx('\\b(?:data|information|details)\\b'),
          ],
          any: [
            rx(
              '\\b(?:our |trusted |selected |business |marketing |commercial |third[- ]party )?partners\\b',
            ),
            rx('\\baffiliates\\b'),
            rx('\\bthird[- ]party (?:companies|vendors)\\b'),
            rx('\\b(?:companies|entities) (?:within|in) our (?:group|family)\\b'),
          ],
        },
      ],
      fr: [
        {
          all: [
            rx(
              '\\b(?:partag\\w*|communiqu\\w*|transm\\w*|divulg\\w*|transf[eé]r\\w*|mett\\w* à (?:la )?disposition|recev\\w* (?:des |vos |les )?(?:données|informations))\\b',
            ),
          ],
          any: [
            rx('\\bpartenaires?\\b'),
            rx('\\bfournisseurs? (?:de services )?(?:marketing|publicitaires?)\\b'),
            rx('\\b(?:sociétés|entités) (?:affiliées|du groupe|de notre groupe)\\b'),
            rx('\\bfiliales\\b'),
            rx('\\btiers de confiance\\b'),
          ],
        },
      ],
    },
    negation: 'negatable',
    negatedGreenRuleId: 'no-sharing',
    suppressedBy: ['data-sale-sharing'],
  },
  {
    id: 'foreign-law',
    severity: 'orange',
    label: 'Droit ou tribunal étranger',
    explanation:
      'En cas de litige, c’est un droit étranger ou un tribunal à l’étranger qui s’applique, ce qui rend vos recours plus difficiles.',
    labelEn: 'Foreign law or court',
    explanationEn:
      'Disputes fall under a foreign law or a foreign court, which makes your remedies harder.',
    patterns: {
      en: [
        {
          any: [
            rx(
              '\\bgoverned by (?:and construed in accordance with )?(?:the )?(?:federal |substantive )?laws? of (?:the )?(?:State of )?(?:California|Delaware|New York|Washington|Texas|Ireland|England|Singapore|the United States|Luxembourg|the Netherlands|Sweden)\\b',
            ),
            rx(
              '\\b(?:subject to|in accordance with|construed under|interpreted under) (?:the )?laws? of (?:the )?(?:State of )?(?:California|Delaware|New York|Washington|Texas|Ireland|England(?: and Wales)?|Singapore|the United States|Luxembourg|the Netherlands|Sweden)\\b',
            ),
            rx(
              '\\b(?:courts?|tribunals?) (?:located )?(?:in|of) (?:the )?(?:State of |County of |Northern District of )?(?:California|Delaware|New York|Washington|Texas|Ireland|England|Singapore|the United States|Santa Clara|San Francisco|King County|Dublin|London|Luxembourg|the Netherlands|Stockholm)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\bdroit (?:américain|californien|irlandais|anglais|luxembourgeois|néerlandais|suédois|singapourien|de l['’]État de (?:Californie|New York|Delaware|Washington))\\b",
            ),
            rx(
              "\\blois? (?:de|des|du) (?:l['’]État de |l['’])?(?:Californie|Delaware|New York|Irlande|Angleterre|Suède|Singapour|Luxembourg|Pays-Bas|États-Unis|Etats-Unis)\\b",
            ),
            rx(
              '\\b(?:tribunaux|juridictions?|cours?) (?:\\w+ ){0,3}(?:de|du|des|en|aux?) (?:Californie|Delaware|New York|Irlande|Dublin|Angleterre|Londres|Singapour|États-Unis|Etats-Unis|Luxembourg|Pays-Bas|Amsterdam|Santa Clara|San Francisco|Suède|Stockholm)\\b',
            ),
          ],
        },
      ],
    },
    counterSignals: {
      en: [rx('\\b(?:French law|laws of France|courts? of (?:Paris|France)|French courts)\\b')],
      fr: [rx('\\b(?:droit français|loi française)\\b')],
    },
    negation: 'insensitive',
  },

  // 🟢 Correct (uniquement si le texte l'énonce explicitement) --------------------------------
  {
    id: 'no-data-sale',
    severity: 'green',
    label: 'Engagement à ne pas vendre vos données',
    explanation: 'Le texte affirme explicitement que vos données ne sont pas vendues.',
    labelEn: 'Commitment not to sell your data',
    explanationEn: 'The text explicitly states that your data is not sold.',
    patterns: {
      en: [
        {
          any: [
            rx(
              "\\b(?:we|company) (?:do not|don't|will not|won't|never|does not|doesn't)(?: and will not)? (?:sell|rent|trade)\\b",
            ),
            rx('\\b(?:is|are|will) never (?:be )?sold\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              '\\b(?:nous )?ne (?:vendons|vendrons|revendons|louons|commercialisons) (?:jamais|pas|aucune?)\\b',
            ),
            rx(
              '\\bne (?:sont|seront) (?:jamais |en aucun cas )?(?:vendues|revendues|louées|commercialisées)\\b',
            ),
            rx(
              '\\bne (?:transmettra|transmet|transmettons) ni ne (?:revendra|vendra|revend|vend)\\b',
            ),
            rx('\\baucune (?:vente|revente|commercialisation) de (?:vos )?données\\b'),
          ],
        },
      ],
    },
    negation: 'insensitive',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['data-sale-sharing'],
  },
  {
    id: 'deletion-right',
    severity: 'green',
    label: 'Droit de suppression de vos données',
    explanation:
      'Le texte indique que vous pouvez demander la suppression de vos données ou de votre compte.',
    labelEn: 'Right to delete your data',
    explanationEn: 'The text states that you can ask for your data or account to be deleted.',
    patterns: {
      en: [
        {
          any: [
            // « We reserve the right to delete… » est un droit du service, pas le vôtre.
            rx(
              '(?<!\\breserves? (?:the )?)\\bright to (?:request |ask for |obtain )?(?:[\\w,]+ ){0,4}?(?:the )?(?:delet\\w*|eras\\w*|be forgotten)\\b',
            ),
            rx(
              '\\byou (?:can|may) (?:request (?:that we )?|ask us to )?(?:delete|erase|remove) (?:your|all of your|any of your)\\b',
            ),
            rx('\\brequest (?:the )?(?:deletion|erasure) of (?:your|the)\\b'),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx("\\bdroit (?:à l['’]effacement|de suppression|d['’]effacement|à l['’]oubli)\\b"),
            rx(
              "\\bvous pouvez (?:\\w+ ){0,3}(?:supprimer|effacer|demander la suppression|demander l['’]effacement)\\b",
            ),
            rx(
              "\\b(?:exiger|demander|obtenir|solliciter) (?:la suppression|l['’]effacement) (?:de vos|des|de toutes vos|de votre) (?:données|informations|compte)\\b",
            ),
          ],
        },
      ],
    },
    negation: 'negatable',
  },
  {
    id: 'notice-before-change',
    severity: 'green',
    label: 'Préavis avant modification',
    explanation: 'Le texte s’engage à vous prévenir à l’avance avant de modifier les conditions.',
    labelEn: 'Notice before changes',
    explanationEn: 'The text commits to warning you in advance before changing the terms.',
    patterns: {
      en: [
        {
          any: [
            rx(
              "\\b(?:we will|we'll|we shall|we are going to) (?:\\w+ ){0,3}(?:notify|inform|email|tell) (?:you|our users|users)\\b[^.]{0,140}\\b(?:before|prior to|in advance|at least \\d+ days|\\d+ days)\\b",
            ),
            rx("\\b(?:at least )?\\d+ days[’']? (?:prior |advance )?(?:written )?notice\\b"),
            rx(
              '(?<!\\bwithout (?:any )?)\\b(?:prior|advance|reasonable) notice (?:of|before) (?:any )?(?:material )?changes?\\b',
            ),
            rx(
              '\\b(?:will|shall) (?:\\w+ ){0,3}(?:notify|inform|email) (?:you|users|members|each member|customers)\\b[^.]{0,140}\\b(?:before|prior to|in advance|at least \\d+ days|\\d+ days)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\bnous vous (?:en )?(?:informerons|notifierons|préviendrons|avertirons)\\b[^.]{0,140}\\b(?:avant|préalablement|au moins \\d+ jours|\\d+ jours|à l['’]avance)\\b",
            ),
            rx("\\bpréavis (?:de|d['’]au moins|minimum de) \\d+ (?:jours|semaines|mois)\\b"),
            rx(
              "\\b(?:informé|notifié|averti|prévenu)e?s? (?:\\w+ ){0,5}(?:au moins )?\\d+ jours (?:avant|à l['’]avance)\\b",
            ),
            rx(
              '\\b(?:notifiée?s?|communiquée?s?) (?:\\w+ ){0,4}avant (?:son|leur) entrée en vigueur\\b',
            ),
            rx(
              "\\b(?:informera|notifiera|préviendra|avertira)\\b[^.]{0,280}\\b(?:avant|préalablement|à l['’]avance|préavis)\\b",
            ),
            rx(
              "\\b(?:\\d+|un|une|deux|trois|quinze|trente)(?: \\(\\d+\\))? (?:jours?|semaines?|mois) avant (?:leur|son|sa) (?:prise d['’]effet|entrée en vigueur)\\b",
            ),
          ],
        },
      ],
    },
    negation: 'negatable',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['unilateral-change'],
  },
  {
    id: 'no-ai-training',
    severity: 'green',
    label: 'Pas d’entraînement d’IA sur vos contenus',
    explanation:
      'Le texte affirme explicitement que vos contenus ne servent pas à entraîner des IA.',
    labelEn: 'No AI training on your content',
    explanationEn: 'The text explicitly states that your content is not used to train AI.',
    patterns: {
      en: [
        {
          any: [
            rx(
              "\\b(?:we|do) (?:do not|don't|will not|won't|never) (?:use|train)\\b[^.]{0,80}\\b(?:train\\w*|machine learning|models?)\\b",
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\bn['’]utilis(?:ons|erons) (?:pas|jamais)\\b[^.]{0,100}\\b(?:entraîn\\w*|intelligence artificielle|modèles?)\\b",
            ),
            rx(
              '\\bne (?:sont|seront) (?:pas|jamais) utilisé\\w* (?:\\w+ ){0,5}(?:entraîn\\w*|intelligence artificielle)\\b',
            ),
          ],
        },
      ],
    },
    negation: 'insensitive',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['ai-training'],
  },
  {
    id: 'no-sharing',
    severity: 'green',
    label: 'Pas de partage avec des tiers',
    explanation:
      'Le texte affirme explicitement que vos données ne sont pas partagées avec des tiers ou partenaires.',
    labelEn: 'No sharing with third parties',
    explanationEn:
      'The text explicitly states that your data is not shared with third parties or partners.',
    patterns: {
      en: [
        {
          any: [
            rx(
              "\\bwe (?:do not|don't|will not|won't|never) (?:share|disclose|rent)\\b[^.]{0,80}\\b(?:third parties|partners|advertisers)\\b",
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              '\\bne (?:partageons|communiquons|transmettons|divulguons|cédons) (?:jamais|pas|aucune?)\\b[^.]{0,100}\\b(?:tiers|partenaires|annonceurs)\\b',
            ),
            rx(
              '\\bne (?:transmet|transmettra|transmettons|partage|partagera|partageons|communique|communiquera|communiquons|cède|cédera|cédons) ni\\b[^.]{0,60}\\b(?:données|informations)\\b',
            ),
            rx(
              '\\bne (?:sont|seront) (?:jamais |en aucun cas )?(?:partagées|communiquées|transmises|cédées) (?:à|avec) (?:des |nos )?(?:tiers|partenaires)\\b',
            ),
          ],
        },
      ],
    },
    negation: 'insensitive',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['data-sale-sharing', 'partner-sharing'],
  },
  {
    id: 'no-ad-tracking',
    severity: 'green',
    label: 'Pas de traceurs publicitaires',
    explanation:
      'Le texte affirme explicitement ne pas utiliser de traceurs ou cookies publicitaires.',
    labelEn: 'No advertising trackers',
    explanationEn: 'The text explicitly states that no advertising trackers or cookies are used.',
    patterns: {
      en: [
        {
          any: [
            rx(
              "\\bwe (?:do not|don't|never) (?:use|serve|show|allow)\\b[^.]{0,50}\\b(?:advertising|ad|tracking|third-party) (?:cookies|trackers|pixels)\\b",
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\bn['’]utilis(?:ons|e) (?:pas|aucun) (?:de )?(?:cookies?|traceurs?) (?:publicitaires|de ciblage|de suivi|tiers)\\b",
            ),
            rx('\\baucun (?:cookie|traceur) (?:publicitaire|de ciblage|de suivi)\\b'),
          ],
        },
      ],
    },
    negation: 'insensitive',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['cross-site-tracking'],
  },
  {
    id: 'data-stays-in-eu',
    severity: 'green',
    label: 'Données conservées dans l’UE',
    explanation: 'Le texte affirme explicitement que vos données restent dans l’Union européenne.',
    labelEn: 'Data kept in the EU',
    explanationEn: 'The text explicitly states that your data stays in the European Union.',
    patterns: {
      en: [
        {
          any: [
            rx(
              '\\b(?:stored|hosted|processed) (?:exclusively |only |solely )?(?:with)?in (?:the )?(?:EU|EEA|European Union|France)\\b',
            ),
          ],
        },
      ],
      fr: [
        {
          any: [
            rx(
              "\\bhébergé\\w* (?:et traité\\w* )?(?:exclusivement |uniquement )?(?:sur des serveurs (?:situés|localisés) )?(?:en France|en Union [ée]uropéenne|(?:dans|au sein de) l['’](?:UE|Union [ée]uropéenne|EEE|Espace économique européen))\\b",
            ),
            rx('\\bne (?:sont|seront) (?:pas|jamais) transf[ée]r\\w* (?:hors|en dehors)\\b'),
            rx('\\bne transf[ée]rons (?:pas|jamais|aucune)\\b'),
          ],
        },
      ],
    },
    counterSignals: {
      en: [
        rx(
          '\\b(?:where(?:ver)? possible|as far as (?:possible|practicable)|generally|in principle|primarily|mainly)\\b',
        ),
        rxCase('\\b(?:EU|EEA|European Union|France) (?:and|or) (?:in )?(?:the )?[A-Z]'),
      ],
      fr: [
        rx(
          '\\b(?:dans la mesure du possible|autant que possible|en principe|généralement|principalement|de préférence)\\b',
        ),
        rxCase(
          "\\b(?:UE|EEE|Union [ée]uropéenne|France) (?:et|ou) (?:au|aux|en|dans|à) (?:l['’])?\\p{Lu}",
        ),
      ],
    },
    negation: 'negatable',
    /** Une exception (« sauf… ») a rétabli le point rouge ou orange : pas de point vert. */
    suppressedBy: ['transfer-outside-eu'],
  },
];

export const RULES_BY_ID: ReadonlyMap<string, Rule> = new Map(RULES.map((rule) => [rule.id, rule]));

export function getRule(id: string): Rule {
  const rule = RULES_BY_ID.get(id);
  if (!rule) throw new Error(`Règle inconnue : ${id}`);
  return rule;
}
