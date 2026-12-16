/**
 * Construction de l'interface par nœuds DOM. Le texte (y compris celui des pages analysées)
 * passe toujours par des nœuds texte : innerHTML et équivalents sont interdits (règle ESLint).
 */
export type Child = Node | string | number | null | undefined | false;

export interface Props {
  class?: string;
  id?: string;
  attrs?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (event: Event) => void>>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (props.class) element.className = props.class;
  if (props.id) element.id = props.id;
  for (const [name, value] of Object.entries(props.attrs ?? {})) element.setAttribute(name, value);
  for (const [type, listener] of Object.entries(props.on ?? {})) {
    element.addEventListener(type, listener);
  }
  append(element, ...children);
  return element;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(
      typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child,
    );
  }
}

export function clear(element: Element): void {
  while (element.firstChild) element.removeChild(element.firstChild);
}

/** Bouton accessible au clavier (type="button" pour ne jamais soumettre de formulaire). */
export function button(
  label: string,
  onClick: (event: Event) => void,
  className = '',
  attrs: Record<string, string> = {},
): HTMLButtonElement {
  return h(
    'button',
    { class: className, attrs: { type: 'button', ...attrs }, on: { click: onClick } },
    label,
  );
}

/** Lien externe : nouvel onglet, sans référent ni accès à la page d'origine. */
export function externalLink(href: string, label: string): HTMLAnchorElement {
  return h('a', { attrs: { href, target: '_blank', rel: 'noopener noreferrer' } }, label);
}
