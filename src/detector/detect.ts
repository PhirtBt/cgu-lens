/**
 * Détection d'un document juridique à partir d'un instantané de page (fonction pure, testable
 * sans navigateur). Les signaux sont pondérés et combinés ; aucun ne suffit seul.
 */
import type { DetectionResult, DetectionSignal, LegalDocType, LegalLink } from '../shared/types';
import { countWords, detectLanguage } from '../analyzer/text';
import {
  BLOG_URL_HINT,
  DOC_TYPE_PATTERNS,
  LEGAL_TERMS,
  LEGAL_URL_PATTERNS,
  NUMBERED_CLAUSE,
} from './vocabulary';

export interface RawLink {
  href: string;
  text: string;
  context: LegalLink['context'];
}

export interface PageSnapshot {
  url: string;
  title: string;
  /** Titres h1 visibles. */
  h1: readonly string[];
  /** Titres h1 à h4 visibles, dans l'ordre du document (les 60 premiers). */
  headings: readonly string[];
  /** Texte visible de la zone principale (ou de la modale juridique). */
  text: string;
  links: readonly RawLink[];
  hasPasswordField: boolean;
  /** Balisage d'article daté ou signé (blog, actualité). */
  hasArticleMarkers: boolean;
  /** Vrai si `text` provient d'une fenêtre modale ouverte. */
  inModal: boolean;
}

/** Seuil de score pour conclure qu'une page EST un document juridique. */
export const LEGAL_DOCUMENT_THRESHOLD = 6;
/** Densité minimale de vocabulaire juridique (occurrences pour 1 000 mots). */
export const MIN_LEGAL_DENSITY = 6;
/** Nombre minimal de mots d'un document juridique. */
export const MIN_LEGAL_WORDS = 200;
/** Score minimal d'un lien pour être proposé. */
export const LINK_THRESHOLD = 2;

export function classifyText(text: string): LegalDocType | null {
  for (const { type, pattern } of DOC_TYPE_PATTERNS) {
    if (pattern.test(text)) return type;
  }
  return null;
}

export function classifyUrl(url: string): LegalDocType | null {
  let path: string;
  try {
    const parsed = new URL(url);
    path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    path = url;
  }
  for (const { type, pattern } of LEGAL_URL_PATTERNS) {
    if (pattern.test(path)) return type;
  }
  return null;
}

/**
 * Type d'un document lu sans page web (PDF, texte analysé quand même) : son titre, puis le début
 * de son premier bloc (l'intitulé, en général), puis son adresse. Le corps du texte n'est pas
 * utilisé : des CGU parlent aussi de « données personnelles ».
 */
export function classifyDocument(title: string, firstBlock: string, url: string): LegalDocType {
  return (
    classifyText(title) ?? classifyText(firstBlock.slice(0, 160)) ?? classifyUrl(url) ?? 'unknown'
  );
}

/** Occurrences de vocabulaire juridique pour 1 000 mots (FR + EN, la langue est mixte parfois). */
export function legalDensity(text: string): number {
  const words = countWords(text);
  if (words === 0) return 0;
  const sample = text.length > 200_000 ? text.slice(0, 200_000) : text;
  const sampleWords = sample === text ? words : countWords(sample);
  const hits = (sample.match(LEGAL_TERMS) ?? []).length;
  return (hits / Math.max(1, sampleWords)) * 1000;
}

function sameOrigin(href: string, pageUrl: string): boolean {
  try {
    return new URL(href, pageUrl).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

/** Liens vers des documents juridiques, du plus pertinent au moins pertinent. */
export function scoreLinks(links: readonly RawLink[], pageUrl: string): LegalLink[] {
  const byHref = new Map<string, LegalLink>();
  for (const link of links) {
    let absolute: string;
    try {
      const parsed = new URL(link.href, pageUrl);
      if (
        parsed.protocol !== 'https:' &&
        parsed.protocol !== 'http:' &&
        parsed.protocol !== 'file:'
      )
        continue;
      absolute = parsed.href;
    } catch {
      continue;
    }
    const text = link.text.trim().replace(/\s+/g, ' ');
    if (text.length > 120) continue;
    const textType = classifyText(text);
    const urlType = classifyUrl(absolute);
    let score = 0;
    if (textType) score += 2;
    if (urlType) score += 1;
    if (link.context === 'footer') score += 1;
    if (link.context === 'checkbox') score += 3;
    if (link.context === 'banner') score += 1;
    // Le texte seul « privacy » ou « cookies » dans un article ne suffit pas sans URL parlante.
    if (link.context === 'body' && !urlType) score -= 1;
    const type = textType ?? urlType;
    if (!type || score < LINK_THRESHOLD) continue;
    const candidate: LegalLink = {
      href: absolute,
      text: text.length > 0 ? text : absolute,
      type,
      score,
      context: link.context,
      sameOrigin: sameOrigin(absolute, pageUrl),
    };
    const previous = byHref.get(absolute);
    if (!previous || previous.score < candidate.score) byHref.set(absolute, candidate);
  }
  return [...byHref.values()].sort((a, b) => b.score - a.score || a.text.localeCompare(b.text));
}

export function detectLegalDocument(page: PageSnapshot): DetectionResult {
  const signals: DetectionSignal[] = [];
  const add = (name: string, weight: number) => {
    signals.push({ name, weight });
  };

  const urlType = classifyUrl(page.url);
  const titleType = classifyText(page.title);
  const headingType = page.h1.map(classifyText).find((type) => type !== null) ?? null;
  const words = countWords(page.text);
  const density = legalDensity(page.text);
  const clauses = page.headings.filter((heading) => NUMBERED_CLAUSE.test(heading.trim())).length;

  if (urlType) add(`url:${urlType}`, 3);
  if (titleType) add(`titre:${titleType}`, 2);
  if (headingType) add(`h1:${headingType}`, 3);
  if (page.inModal && (titleType ?? headingType ?? classifyText(page.text.slice(0, 200)))) {
    add('modale', 2);
  }
  if (density >= 30) add('vocabulaire:très-dense', 4);
  else if (density >= 18) add('vocabulaire:dense', 3);
  else if (density >= MIN_LEGAL_DENSITY) add('vocabulaire:présent', 1);
  else add('vocabulaire:rare', -3);
  if (clauses >= 5) add('clauses-numérotées', 2);
  if (words >= 600) add('longueur', 1);
  if (words < MIN_LEGAL_WORDS) add('trop-court', -4);
  if (page.hasArticleMarkers) add('article-daté', -3);
  if (BLOG_URL_HINT.test(safePath(page.url))) add('url:blog', -3);
  if (page.hasPasswordField) add('formulaire-connexion', -3);

  const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
  const links = scoreLinks(page.links, page.url);
  const isLegal =
    score >= LEGAL_DOCUMENT_THRESHOLD && density >= MIN_LEGAL_DENSITY && words >= MIN_LEGAL_WORDS;

  let docType: LegalDocType = 'unknown';
  if (isLegal)
    docType =
      headingType ?? titleType ?? urlType ?? classifyText(page.text.slice(0, 2000)) ?? 'unknown';
  else if (links[0]) docType = links[0].type;

  return {
    verdict: isLegal ? 'legal-document' : links.length > 0 ? 'links-to-legal' : 'none',
    score,
    docType,
    signals,
    links,
    inModal: isLegal && page.inModal,
  };
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/** Langue du texte pour l'affichage (« langue non prise en charge »). */
export function pageLanguage(page: PageSnapshot): 'fr' | 'en' | 'other' {
  return detectLanguage(page.text).language;
}
