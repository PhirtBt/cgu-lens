/**
 * Lecture du DOM : instantané pour la détection et extraction du texte visible en blocs.
 * Parcourt le Shadow DOM ouvert, et fermé quand `chrome.dom.openOrClosedShadowRoot` est
 * disponible (scripts de contenu). Fonctionne aussi dans jsdom pour les tests.
 */
import type { RawBlock } from '../analyzer/text';
import {
  MIN_LEGAL_DENSITY,
  MIN_LEGAL_WORDS,
  legalDensity,
  type PageSnapshot,
  type RawLink,
} from './detect';
import { countWords } from '../analyzer/text';
import { CONSENT_CONTAINER_HINT, FOOTER_HINT } from './vocabulary';
import {
  UI_HOST_ID,
  defaultShadowOpener,
  forEachElementDeep,
  isElement,
  isHidden,
  parentAcrossShadow,
  type ShadowOpener,
} from '../shared/dom';

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'SVG',
  'CANVAS',
  'IFRAME',
  'FRAME',
  'OBJECT',
  'EMBED',
  'VIDEO',
  'AUDIO',
  'SELECT',
  'TEXTAREA',
  'INPUT',
  'BUTTON',
  'HEAD',
  'META',
  'LINK',
  'IMG',
  'PICTURE',
  'MAP',
]);

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'BODY',
  'CAPTION',
  'CENTER',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'HEADER',
  'HR',
  'LEGEND',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

/** Zones de navigation ignorées quand on lit la page entière (pas une modale ni un <main>). */
const LAYOUT_TAGS = new Set(['NAV', 'HEADER', 'FOOTER', 'ASIDE']);

const MODAL_SELECTOR = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';

export interface ReadOptions {
  shadowOpener?: ShadowOpener;
  frameId?: number;
  /**
   * Adresse du document, pour un document sans fenêtre (DOMParser) dont `location` est nul :
   * page liée lue par le panneau.
   */
  url?: string;
}

interface ExtractState {
  blocks: RawBlock[];
  buffer: string[];
  heading?: string;
  frameId?: number;
  skipLayout: boolean;
  shadowOpener: ShadowOpener;
}

function flush(state: ExtractState): void {
  const text = state.buffer.join('').replace(/\s+/g, ' ').trim();
  state.buffer = [];
  if (text.length === 0) return;
  const block: RawBlock = { text };
  if (state.heading !== undefined) block.heading = state.heading;
  if (state.frameId !== undefined) block.frameId = state.frameId;
  state.blocks.push(block);
}

function pushHeading(text: string, state: ExtractState): void {
  if (text.length === 0) return;
  state.heading = text;
  const block: RawBlock = { text, heading: text, isHeading: true };
  if (state.frameId !== undefined) block.frameId = state.frameId;
  state.blocks.push(block);
}

/** Texte d'un bloc préformaté avec ses sauts de ligne (éléments masqués et scripts exclus). */
function preformattedText(element: Element, state: ExtractState): string {
  const parts: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (!isElement(node)) return;
    const tag = node.tagName.toUpperCase();
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }
    if (node.id === UI_HOST_ID || SKIP_TAGS.has(tag) || isHidden(node)) return;
    const block = BLOCK_TAGS.has(tag);
    if (block) parts.push('\n');
    const shadow = state.shadowOpener(node);
    for (const child of Array.from((shadow ?? node).childNodes)) visit(child);
    if (block) parts.push('\n');
  };
  for (const child of Array.from(element.childNodes)) visit(child);
  return parts.join('');
}

/** Titre Markdown (« ### Article 8 - Loi applicable ») dans un texte brut. */
const MARKDOWN_HEADING = /^ {0,3}#{1,6}[ \t]+(\S.*?)(?:[ \t]+#+)?[ \t]*$/u;
/** Début d'élément de liste dans un texte brut (« - », « * », « 1. », « 2) »). */
const PLAIN_LIST_ITEM = /^\s*(?:[-*+•]|\d{1,3}[.)])\s+\S/u;

/**
 * Texte brut (document .txt ou .md affiché par Chrome, bloc <pre>) : un bloc par paragraphe
 * (lignes vides) et par élément de liste, les titres Markdown à part. Sinon tout le document
 * formerait un seul bloc et une phrase pourrait déborder sur le titre de l'article suivant.
 */
function pushPreformatted(text: string, state: ExtractState): void {
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim().length === 0) {
      flush(state);
      continue;
    }
    const heading = MARKDOWN_HEADING.exec(line);
    if (heading) {
      flush(state);
      pushHeading((heading[1] ?? '').trim(), state);
      continue;
    }
    if (PLAIN_LIST_ITEM.test(line)) flush(state);
    state.buffer.push(`${line}\n`);
  }
  flush(state);
}

function textOf(element: Element, state: ExtractState): string {
  const inner: ExtractState = { ...state, blocks: [], buffer: [], skipLayout: false };
  walkChildren(element, inner);
  return [...inner.blocks.map((b) => b.text), inner.buffer.join('')]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function walkChildren(element: Element | ShadowRoot, state: ExtractState): void {
  const shadow = isElement(element) ? state.shadowOpener(element) : null;
  const children: readonly Node[] = shadow
    ? Array.from(shadow.childNodes)
    : Array.from(element.childNodes);
  for (const child of children) walk(child, state);
}

function walk(node: Node, state: ExtractState): void {
  if (node.nodeType === 3) {
    state.buffer.push(node.nodeValue ?? '');
    return;
  }
  if (!isElement(node)) return;
  const tag = node.tagName.toUpperCase();
  if (node.id === UI_HOST_ID) return;
  if (tag === 'BR') {
    state.buffer.push(' ');
    return;
  }
  if (SKIP_TAGS.has(tag)) return;
  if (state.skipLayout && LAYOUT_TAGS.has(tag)) return;
  if (isHidden(node)) return;

  if (/^H[1-6]$/.test(tag)) {
    flush(state);
    pushHeading(textOf(node, state), state);
    return;
  }

  if (tag === 'PRE') {
    flush(state);
    pushPreformatted(preformattedText(node, state), state);
    return;
  }

  if (tag === 'SLOT') {
    const assigned = (node as HTMLSlotElement).assignedNodes({ flatten: true });
    if (assigned.length > 0) {
      for (const child of assigned) walk(child, state);
      return;
    }
  }

  const block = BLOCK_TAGS.has(tag);
  if (block) flush(state);
  walkChildren(node, state);
  if (block) flush(state);
}

/** Extrait le texte visible d'un élément en blocs (paragraphes, éléments de liste, titres). */
export function extractBlocks(
  root: Element,
  options: ReadOptions & { skipLayout?: boolean } = {},
): RawBlock[] {
  const state: ExtractState = {
    blocks: [],
    buffer: [],
    skipLayout: options.skipLayout ?? false,
    shadowOpener: options.shadowOpener ?? defaultShadowOpener(),
  };
  if (options.frameId !== undefined) state.frameId = options.frameId;
  walkChildren(root, state);
  flush(state);
  return state.blocks;
}

function blocksText(blocks: readonly RawBlock[], limit = 200_000): string {
  let out = '';
  for (const block of blocks) {
    if (out.length > limit) break;
    out += `${block.text}\n`;
  }
  return out;
}

function hintOf(element: Element): string {
  const className = typeof element.className === 'string' ? element.className : '';
  return `${element.id} ${className}`;
}

function linkContext(anchor: Element): RawLink['context'] {
  let checkbox = false;
  let current: Element | null = anchor;
  for (let depth = 0; current && depth < 12; depth++) {
    const tag = current.tagName.toUpperCase();
    if (depth <= 3 && (tag === 'LABEL' || depth <= 2)) {
      if (current.querySelector('input[type="checkbox"], [role="checkbox"]')) checkbox = true;
      if (tag === 'LABEL') {
        const control = (current as HTMLLabelElement).control;
        if (control?.tagName === 'INPUT' && (control as HTMLInputElement).type === 'checkbox') {
          checkbox = true;
        }
      }
    }
    if (checkbox) return 'checkbox';
    const role = current.getAttribute('role');
    if (
      CONSENT_CONTAINER_HINT.test(hintOf(current)) ||
      role === 'dialog' ||
      role === 'alertdialog' ||
      current.getAttribute('aria-modal') === 'true'
    ) {
      return 'banner';
    }
    if (tag === 'FOOTER' || role === 'contentinfo' || FOOTER_HINT.test(hintOf(current)))
      return 'footer';
    current = parentAcrossShadow(current);
  }
  return 'body';
}

function collectLinks(doc: Document, shadowOpener: ShadowOpener): RawLink[] {
  const links: RawLink[] = [];
  forEachElementDeep(
    doc.documentElement,
    (element) => {
      if (element.tagName.toUpperCase() !== 'A') return;
      // Les protocoles autres que http(s) et file sont écartés par scoreLinks.
      const href = element.getAttribute('href');
      if (href === null || href === '' || href === '#') return;
      const label = element.textContent.trim();
      const text =
        label.length > 0
          ? label
          : (element.getAttribute('aria-label') ?? element.getAttribute('title') ?? '');
      links.push({ href, text, context: linkContext(element) });
    },
    { shadowOpener },
  );
  return links;
}

function visibleTexts(doc: Document, selector: string, shadowOpener: ShadowOpener): string[] {
  const out: string[] = [];
  forEachElementDeep(
    doc.documentElement,
    (element) => {
      if (element.matches(selector) && !isHidden(element)) {
        const text = element.textContent.replace(/\s+/g, ' ').trim();
        if (text.length > 0) out.push(text);
      }
    },
    { shadowOpener },
  );
  return out;
}

function hasArticleMarkers(doc: Document): boolean {
  let markers = 0;
  if (
    doc.querySelector(
      'meta[property="article:published_time"], meta[property="og:type"][content="article"]',
    )
  ) {
    markers++;
  }
  if (doc.querySelector('article time[datetime], main time[datetime], header time[datetime]'))
    markers++;
  if (doc.querySelector('[rel~="author"], [itemprop="author"], .author, .byline, .post-author'))
    markers++;
  return markers >= 2;
}

function hasVisiblePasswordField(doc: Document, shadowOpener: ShadowOpener): boolean {
  const fields: Element[] = [];
  forEachElementDeep(
    doc.documentElement,
    (element) => {
      if (
        element.tagName.toUpperCase() === 'INPUT' &&
        (element as HTMLInputElement).type === 'password' &&
        !isHidden(element)
      ) {
        fields.push(element);
      }
    },
    { shadowOpener },
  );
  return fields.length > 0;
}

/** Fenêtre modale ouverte qui contient un texte juridique (pas un bandeau de consentement). */
function findLegalModal(
  doc: Document,
  options: ReadOptions,
): { element: Element; blocks: RawBlock[] } | null {
  const shadowOpener = options.shadowOpener ?? defaultShadowOpener();
  const candidates: { element: Element; blocks: RawBlock[]; words: number }[] = [];
  forEachElementDeep(
    doc.documentElement,
    (element) => {
      if (!element.matches(MODAL_SELECTOR) || isHidden(element)) return;
      if (CONSENT_CONTAINER_HINT.test(hintOf(element))) return;
      if (element.querySelectorAll('input[type="checkbox"], [role="switch"]').length >= 3) return;
      const blocks = extractBlocks(element, { ...options, shadowOpener });
      const text = blocksText(blocks);
      const words = countWords(text);
      if (words < MIN_LEGAL_WORDS || legalDensity(text) < MIN_LEGAL_DENSITY) return;
      candidates.push({ element, blocks, words });
    },
    { shadowOpener },
  );
  let best: (typeof candidates)[number] | undefined;
  for (const candidate of candidates) {
    if (!best || candidate.words > best.words) best = candidate;
  }
  return best ? { element: best.element, blocks: best.blocks } : null;
}

/** Zone principale : <main>, [role=main], le plus long <article>, sinon <body>. */
function findMainRoot(doc: Document): { root: Element; skipLayout: boolean } {
  const main = doc.querySelector('main, [role="main"]');
  if (main && !isHidden(main)) return { root: main, skipLayout: true };
  let bestArticle: Element | null = null;
  let bestLength = 0;
  for (const article of Array.from(doc.querySelectorAll('article'))) {
    const length = article.textContent.length;
    if (length > bestLength) {
      bestLength = length;
      bestArticle = article;
    }
  }
  if (bestArticle && bestLength > 2000) return { root: bestArticle, skipLayout: true };
  return { root: doc.body, skipLayout: true };
}

export interface PageReading {
  snapshot: PageSnapshot;
  /** Blocs de texte à analyser (la modale juridique si elle existe, sinon la zone principale). */
  blocks: RawBlock[];
}

export function readPage(doc: Document, options: ReadOptions = {}): PageReading {
  const shadowOpener = options.shadowOpener ?? defaultShadowOpener();
  const modal = findLegalModal(doc, { ...options, shadowOpener });
  let blocks: RawBlock[];
  if (modal) {
    blocks = modal.blocks;
  } else {
    const { root, skipLayout } = findMainRoot(doc);
    blocks = extractBlocks(root, { ...options, shadowOpener, skipLayout });
  }
  const headings = blocks
    .filter((b) => b.isHeading === true)
    .map((b) => b.text)
    .slice(0, 60);
  const h1 = visibleTexts(doc, 'h1', shadowOpener).slice(0, 5);
  if (modal) {
    const modalHeading = headings[0];
    if (modalHeading !== undefined) h1.unshift(modalHeading);
  }
  const snapshot: PageSnapshot = {
    url: options.url ?? doc.location.href,
    title: doc.title,
    h1,
    headings,
    text: blocksText(blocks),
    links: collectLinks(doc, shadowOpener),
    hasPasswordField: hasVisiblePasswordField(doc, shadowOpener),
    hasArticleMarkers: hasArticleMarkers(doc),
    inModal: modal !== null,
  };
  return { snapshot, blocks };
}
