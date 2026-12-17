/**
 * Catégories de cookies et de traceurs d'un bandeau de consentement : quelles catégories la page
 * annonce, et ce que son propre texte dit, pour chacune, de la collecte, de l'usage et des
 * conséquences d'un refus.
 *
 * Fonction pure : elle ne lit que du texte. Chaque citation renvoyée est une sous-chaîne exacte
 * du texte source (`text.slice(start, end)`), comme pour l'analyse des documents.
 */
import { rx } from '../analyzer/regex';
import { buildDocument, splitSentences } from '../analyzer/text';
import type { SourceDocument } from '../shared/types';

export type CookieCategoryId =
  | 'ads'
  | 'audience'
  | 'social'
  | 'personalization'
  | 'third-parties'
  | 'account'
  | 'device'
  | 'geolocation'
  | 'functional'
  | 'essential';

/** Ordre d'affichage : du plus intrusif au moins intrusif, les indispensables en dernier. */
export const CATEGORY_ORDER: readonly CookieCategoryId[] = [
  'ads',
  'third-parties',
  'account',
  'geolocation',
  'social',
  'personalization',
  'audience',
  'device',
  'functional',
  'essential',
];

export type Aspect = 'collected' | 'use' | 'refuse';

const CATEGORY_PATTERNS: Record<CookieCategoryId, RegExp> = {
  ads: rx(
    '\\b(?:publicit\\w*|annonces? (?:personnalisées|ciblées)|ciblage publicitaire|advertis\\w*|personali[sz]ed ads|targeted ads|ads)\\b',
  ),
  audience: rx(
    "\\b(?:mesures? d['’]audience|études? d['’]audience|statistiques?|analytics?|fréquentation|(?:en )?mesurer (?:la |leur |sa )?(?:performance|fréquentation|audience)|audience measurement|measure (?:performance|audience)|performance measurement)\\b",
  ),
  social: rx(
    '\\b(?:réseaux sociaux|médias sociaux|boutons? de partage|social (?:media|networks?|sharing)|share buttons)\\b',
  ),
  personalization: rx(
    "\\b(?:personnalisation (?:des|du|de vos) contenus?|contenus? (?:et (?:des )?publicités )?personnalisés?|centres? d['’]intérêts?|recommandations?|personali[sz]ed content|content personali[sz]ation|your interests)\\b",
  ),
  'third-parties': rx('\\b(?:tiers|partenaires|third[- ]part(?:y|ies)|vendors|partners)\\b'),
  account: rx(
    "\\b(?:(?:votre|du|d['’]un) compte(?: utilisateur)?|terminaux rattachés|ensemble (?:de vos|des) (?:terminaux|appareils)|your account|linked devices|across (?:your )?devices)\\b",
  ),
  device: rx(
    '\\b(?:stocker (?:et/ou|ou) (?:accéder|lire)|accéder à des informations (?:stockées )?sur (?:un|votre) (?:terminal|appareil)|déposés? et/ou lus?|store and/or access information)\\b',
  ),
  geolocation: rx(
    '\\b(?:géolocalisation|localisation précise|données de (?:géo)?localisation|geolocation|precise location|location data)\\b',
  ),
  functional: rx('\\b(?:fonctionnel(?:le)?s?|préférences|functional(?:ity)?|preferences)\\b'),
  essential: rx(
    '\\b(?:(?:cookies?|traceurs?)(?:/traceurs?)? (?:techniques?|strictement nécessaires|nécessaires|essentiels|indispensables)|strictement nécessaires?|strictly necessary|essential cookies|necessary cookies)\\b',
  ),
};

/** Ce qui est collecté : données, navigation, appareil, identifiants. */
const COLLECTED = rx(
  '\\b(?:données|informations?|adresses? IP|identifiants?|navigation|historique|terminal|appareil|collect\\w*|recueill\\w*|data|information|IP address|identifiers?|browsing|device)\\b',
);

/** À quoi servent les données : finalités, profilage, diffusion, mesure. */
const USE = rx(
  '\\b(?:à des fins de|afin de|fins? de|pour (?:vous )?(?:proposer|afficher|mesurer|personnaliser|diffuser|analyser|améliorer|développer|partager)|permet\\w*|diffuser|mesurer|mener|personnalis\\w*|profil\\w*|cibl\\w*|développer|purposes?|to (?:show|measure|personali[sz]e|deliver|develop|improve)|used? (?:to|for))\\b',
);

/**
 * Début d'un passage sur les conséquences d'un refus. « Vous avez le choix d'accepter ou de
 * refuser » n'en est pas un : seul un refus présenté comme une hypothèse compte.
 */
const REFUSAL = rx(
  "\\b(?:en cas de refus|si vous (?:refusez|ne consentez pas|ne donnez pas votre (?:accord|consentement)|vous y opposez|vous opposez)|à défaut (?:de consentement|d['’]accord)|if you (?:refuse|decline|reject|do not consent|opt out)|should you (?:refuse|decline)|in case of refusal)\\b",
);

/** Nombre de sociétés tierces annoncé (« 50 tiers », « 842 partenaires », « 120 vendors »). */
const PARTNER_COUNT = rx(
  '(\\d[\\d\\s\\u00a0\\u202f.]{0,6})\\s*(?:tiers|partenaires|sociétés partenaires|vendors|partners|third parties)\\b',
);

export interface CategorySource {
  /** Identifiant libre de la source (« banner », « doc:1 ») renvoyé avec chaque citation. */
  id: string;
  doc: SourceDocument;
}

export interface CategoryQuote {
  source: string;
  quote: string;
  start: number;
  end: number;
  aspects: Aspect[];
  /** Vrai pour un passage sur le refus qui ne nomme aucune catégorie (il les concerne toutes). */
  general: boolean;
}

export interface CategoryReport {
  id: CookieCategoryId;
  /** Où la catégorie apparaît : texte de la page, case du bandeau, ou les deux. */
  inText: boolean;
  inToggles: boolean;
  /** État des cases de cette catégorie dans le bandeau (vide si aucune case). */
  toggles: { title: string; checked: boolean }[];
  /** Passages cités, au plus 3, ceux du bandeau d'abord. */
  quotes: CategoryQuote[];
  /** Aspects que la page traite (au moins une citation qui en parle). */
  covered: Aspect[];
  /** Nombre de partenaires annoncé (catégorie « tiers » seulement). */
  partners?: number;
}

const MAX_QUOTES = 3;

/** Texte d'un bandeau (ses paragraphes) en document : les citations en sont des sous-chaînes. */
export function bannerDocument(paragraphs: readonly string[], url: string): SourceDocument {
  return buildDocument(
    paragraphs.map((text) => ({ text })),
    { url, title: '', kind: 'text' },
  );
}

export function categoriesIn(text: string): CookieCategoryId[] {
  return CATEGORY_ORDER.filter((id) => CATEGORY_PATTERNS[id].test(text));
}

/** Nombre de sociétés tierces annoncé dans un texte (« 50 tiers »), s'il y en a un. */
export function partnerCount(text: string): number | undefined {
  const match = PARTNER_COUNT.exec(text);
  if (!match?.[1]) return undefined;
  const value = Number(match[1].replace(/[\s\u00a0\u202f.]/g, ''));
  return Number.isInteger(value) && value > 1 ? value : undefined;
}

interface Sentence {
  source: string;
  start: number;
  end: number;
  text: string;
  categories: CookieCategoryId[];
  aspects: Aspect[];
}

function sentencesOf(source: CategorySource): Sentence[] {
  const { doc } = source;
  const sentences: Sentence[] = [];
  // Un passage « en cas de refus » vaut pour la suite de son paragraphe.
  let refusalBlock = -1;
  for (const span of splitSentences(doc)) {
    const text = doc.text.slice(span.start, span.end);
    if (REFUSAL.test(text)) refusalBlock = span.blockIndex;
    const aspects: Aspect[] = [];
    if (span.blockIndex === refusalBlock) aspects.push('refuse');
    else {
      if (COLLECTED.test(text)) aspects.push('collected');
      if (USE.test(text)) aspects.push('use');
    }
    sentences.push({
      source: source.id,
      start: span.start,
      end: span.end,
      text,
      categories: categoriesIn(text),
      aspects,
    });
  }
  return sentences;
}

/**
 * Catégories annoncées par un bandeau (texte et cases), avec ce que la page en dit.
 * `sources` : le bandeau d'abord, puis d'éventuels documents (politique cookies) qui complètent
 * les aspects que le bandeau ne traite pas.
 */
export function explainCategories(
  sources: readonly CategorySource[],
  toggles: readonly { title: string; checked: boolean }[] = [],
): CategoryReport[] {
  const [banner] = sources;
  const bannerSentences = banner ? sentencesOf(banner) : [];
  const otherSentences = sources.slice(1).flatMap(sentencesOf);
  const reports: CategoryReport[] = [];

  for (const id of CATEGORY_ORDER) {
    const toggleStates = toggles.filter((toggle) => CATEGORY_PATTERNS[id].test(toggle.title));
    const inText = bannerSentences.some((s) => s.categories.includes(id));
    if (!inText && toggleStates.length === 0) continue;

    const quotes: CategoryQuote[] = [];
    const covered = new Set<Aspect>();
    const take = (sentence: Sentence, general: boolean) => {
      if (quotes.length >= MAX_QUOTES) return;
      if (quotes.some((q) => q.source === sentence.source && q.start === sentence.start)) return;
      const useful = sentence.aspects.filter((aspect) => !covered.has(aspect));
      if (useful.length === 0) return;
      for (const aspect of sentence.aspects) covered.add(aspect);
      quotes.push({
        source: sentence.source,
        quote: sentence.text,
        start: sentence.start,
        end: sentence.end,
        aspects: [...sentence.aspects],
        general,
      });
    };
    const pool = [bannerSentences, otherSentences];
    for (const sentences of pool) {
      // Passages qui nomment la catégorie, puis passages généraux sur le refus.
      for (const sentence of sentences) {
        if (sentence.categories.includes(id)) take(sentence, false);
      }
      if (id !== 'essential') {
        for (const sentence of sentences) {
          if (sentence.categories.length === 0 && sentence.aspects.includes('refuse')) {
            take(sentence, true);
          }
        }
      }
    }

    const report: CategoryReport = {
      id,
      inText,
      inToggles: toggleStates.length > 0,
      toggles: toggleStates.map((toggle) => ({ title: toggle.title, checked: toggle.checked })),
      quotes,
      covered: (['collected', 'use', 'refuse'] as const).filter((aspect) => covered.has(aspect)),
    };
    if (id === 'third-parties') {
      for (const sentence of bannerSentences) {
        const count = partnerCount(sentence.text);
        if (count !== undefined) {
          report.partners = count;
          break;
        }
      }
    }
    reports.push(report);
  }
  return reports;
}

/** Catégories qu'un refus désactive (tout sauf les indispensables). */
export function isRefusable(id: CookieCategoryId): boolean {
  return id !== 'essential';
}
