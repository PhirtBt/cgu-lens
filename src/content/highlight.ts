/**
 * Mise en évidence d'une citation dans la page, sans modifier le DOM de la page : l'API CSS
 * Custom Highlight colore une plage de texte ; à défaut, la sélection du navigateur est utilisée.
 *
 * La recherche ignore les espaces : la citation vient du texte normalisé (blocs, espaces
 * compactés), alors que la page peut séparer les mots par des balises ou des retours à la ligne.
 */
import { defaultShadowOpener, isOwnUi, type ShadowOpener } from '../shared/dom';

const SKIPPED = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA']);
export const HIGHLIGHT_NAME = 'cgu-lens-quote';

interface Position {
  node: Text;
  offset: number;
}

function collectTextNodes(root: Node, opener: ShadowOpener, out: Text[]): void {
  for (let child = root.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 3) {
      out.push(child as Text);
    } else if (child.nodeType === 1) {
      const element = child as Element;
      if (SKIPPED.has(element.tagName) || isOwnUi(element)) continue;
      const shadow = opener(element);
      if (shadow) collectTextNodes(shadow, opener, out);
      collectTextNodes(element, opener, out);
    }
  }
}

function compact(text: string): string {
  return text.replace(/[\s\u200b-\u200d\ufeff]+/g, '');
}

/** Plage de texte qui contient la citation (ou son début si elle traverse un Shadow DOM). */
export function findQuoteRange(
  doc: Document,
  quote: string,
  opener: ShadowOpener = defaultShadowOpener(),
): Range | null {
  const target = compact(quote);
  const body = doc.querySelector('body');
  if (target.length === 0 || !body) return null;
  const nodes: Text[] = [];
  collectTextNodes(body, opener, nodes);
  const chars: string[] = [];
  const positions: Position[] = [];
  for (const node of nodes) {
    const data = node.data;
    for (let offset = 0; offset < data.length; offset++) {
      const char = data.charAt(offset);
      if (/[\s\u200b-\u200d\ufeff]/.test(char)) continue;
      chars.push(char);
      positions.push({ node, offset });
    }
  }
  const index = chars.join('').indexOf(target);
  if (index < 0) return null;
  const first = positions[index];
  const last = positions[index + target.length - 1];
  if (!first || !last) return null;
  const range = doc.createRange();
  range.setStart(first.node, first.offset);
  if (first.node.getRootNode() === last.node.getRootNode()) {
    range.setEnd(last.node, last.offset + 1);
  } else {
    range.setEnd(first.node, first.node.data.length);
  }
  return range;
}

interface HighlightRegistry {
  set(name: string, value: unknown): void;
  delete(name: string): void;
}

function highlightApi(
  win: Window,
): { registry: HighlightRegistry; create: (r: Range) => unknown } | null {
  const css = (win as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS;
  const HighlightCtor = (win as unknown as { Highlight?: new (range: Range) => unknown }).Highlight;
  if (!css?.highlights || !HighlightCtor) return null;
  return { registry: css.highlights, create: (range) => new HighlightCtor(range) };
}

const STYLE = `::highlight(${HIGHLIGHT_NAME}) { background-color: #ffe066; color: #111; }`;
const adopted = new WeakMap<Document | ShadowRoot, CSSStyleSheet>();

function ensureStyle(root: Document | ShadowRoot, win: Window): void {
  if (adopted.has(root)) return;
  const SheetCtor = (win as unknown as { CSSStyleSheet: typeof CSSStyleSheet }).CSSStyleSheet;
  const sheet = new SheetCtor();
  sheet.replaceSync(STYLE);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  adopted.set(root, sheet);
}

export function showQuote(doc: Document, quote: string, opener?: ShadowOpener): boolean {
  const range = findQuoteRange(doc, quote, opener);
  const win = doc.defaultView;
  if (!range || !win) return false;
  const api = highlightApi(win);
  const root = range.startContainer.getRootNode();
  if (api && (root.nodeType === 9 || root.nodeType === 11)) {
    ensureStyle(root as Document | ShadowRoot, win);
    if (root !== doc) ensureStyle(doc, win);
    api.registry.set(HIGHLIGHT_NAME, api.create(range));
  } else {
    const selection = win.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  const element = range.startContainer.parentElement;
  element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

export function clearQuote(doc: Document): void {
  const win = doc.defaultView;
  if (!win) return;
  highlightApi(win)?.registry.delete(HIGHLIGHT_NAME);
}
