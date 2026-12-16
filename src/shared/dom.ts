/**
 * Utilitaires DOM communs au détecteur et au module de consentement.
 *
 * Pas de `instanceof HTMLElement` : les tests utilisent des fenêtres jsdom distinctes du
 * contexte global, et un script de contenu vit dans un monde isolé. On s'appuie donc sur
 * `nodeType` et `tagName`.
 */

/** Identifiant de l'hôte de l'interface injectée : jamais lu, observé ni modifié. */
export const UI_HOST_ID = 'cgu-lens-root';

export type ShadowOpener = (element: Element) => ShadowRoot | null;

/** `chrome.dom.openOrClosedShadowRoot` dans un script de contenu, sinon le Shadow DOM ouvert. */
export function defaultShadowOpener(): ShadowOpener {
  const api = (globalThis as { chrome?: { dom?: { openOrClosedShadowRoot?: unknown } } }).chrome
    ?.dom?.openOrClosedShadowRoot;
  if (typeof api === 'function') {
    return (element) => {
      try {
        return (api as (el: Element) => ShadowRoot | null)(element);
      } catch {
        return element.shadowRoot;
      }
    };
  }
  return (element) => element.shadowRoot;
}

export function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

/** Masqué par lui-même : attribut hidden, display:none ou visibility:hidden. */
export function isHidden(element: Element): boolean {
  if ((element as Partial<HTMLElement>).hidden === true) return true;
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  const style = view.getComputedStyle(element);
  return style.display === 'none' || style.visibility === 'hidden';
}

/** Parent en traversant les frontières de Shadow DOM. */
export function parentAcrossShadow(node: Node): Element | null {
  if (node.parentElement) return node.parentElement;
  const root = node.getRootNode();
  return root.nodeType === 11 && 'host' in root ? (root as ShadowRoot).host : null;
}

/** Masqué par lui-même ou par un ancêtre, Shadow DOM compris. */
export function isHiddenDeep(element: Element): boolean {
  for (let current: Element | null = element; current; current = parentAcrossShadow(current)) {
    if (isHidden(current)) return true;
  }
  return false;
}

/** `ancestor` contient `node`, en traversant les frontières de Shadow DOM. */
export function containsDeep(ancestor: Element, node: Node): boolean {
  for (let current: Node | null = node; current; current = parentAcrossShadow(current)) {
    if (current === ancestor) return true;
  }
  return false;
}

/** Élément de l'interface injectée par l'extension (ou contenu dans celle-ci). */
export function isOwnUi(node: Node): boolean {
  for (let current: Node | null = node; current; current = parentAcrossShadow(current)) {
    if (isElement(current) && current.id === UI_HOST_ID) return true;
  }
  return false;
}

export interface DeepWalkOptions {
  shadowOpener?: ShadowOpener;
  /** Sous-arbres à ignorer entièrement (l'élément n'est pas visité). */
  prune?: (element: Element) => boolean;
}

/** Visite tous les éléments, Shadow DOM compris. */
export function forEachElementDeep(
  root: Node,
  visit: (element: Element) => void,
  options: DeepWalkOptions = {},
): void {
  const shadowOpener = options.shadowOpener ?? defaultShadowOpener();
  const prune = options.prune;
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) break;
    if (isElement(node)) {
      if (prune?.(node) === true) continue;
      visit(node);
      const shadow = shadowOpener(node);
      if (shadow) stack.push(shadow);
    }
    for (let i = node.childNodes.length - 1; i >= 0; i--) {
      const child = node.childNodes[i];
      if (child) stack.push(child);
    }
  }
}

/** Tous les éléments qui correspondent au sélecteur, Shadow DOM compris. */
export function querySelectorAllDeep(
  root: Node,
  selector: string,
  options: DeepWalkOptions = {},
): Element[] {
  const found: Element[] = [];
  forEachElementDeep(
    root,
    (element) => {
      if (element.matches(selector)) found.push(element);
    },
    options,
  );
  return found;
}
