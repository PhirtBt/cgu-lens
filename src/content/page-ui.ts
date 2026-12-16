/**
 * Interface injectée dans la page : un hôte unique dont le Shadow DOM fermé isole nos styles,
 * une bannière discrète (mode automatique) et une note près du bouton de validation.
 * Aucun texte n'est inséré avec innerHTML : uniquement des nœuds créés et `textContent`.
 */
import { UI_HOST_ID } from '../shared/dom';

const STYLE = `
:host { all: initial; }
.box { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 360px;
  font: 14px/1.45 system-ui, sans-serif; color: #102a43; background: #fff; border: 2px solid #1d4ed8;
  border-radius: 10px; padding: 12px 14px; box-shadow: 0 6px 24px rgba(0,0,0,.25); }
.box.note { left: 16px; right: auto; border-color: #15803d; }
.title { font-weight: 700; margin: 0 0 4px; }
.text { margin: 0 0 8px; }
.small { font-size: 12px; color: #334e68; margin: 0 0 8px; }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
button { font: inherit; border-radius: 6px; padding: 4px 10px; cursor: pointer;
  border: 1px solid #1d4ed8; background: #fff; color: #1d4ed8; }
button.primary { background: #1d4ed8; color: #fff; }
button:focus-visible { outline: 3px solid #f59e0b; outline-offset: 2px; }
@media (prefers-color-scheme: dark) {
  .box { background: #111827; color: #f3f4f6; border-color: #60a5fa; }
  .box.note { border-color: #4ade80; }
  .small { color: #cbd5e1; }
  button { background: #111827; color: #93c5fd; border-color: #60a5fa; }
  button.primary { background: #2563eb; color: #fff; }
}`;

let shadow: ShadowRoot | null = null;

function root(doc: Document): ShadowRoot {
  if (shadow?.host.isConnected) return shadow;
  const host = doc.createElement('div');
  host.id = UI_HOST_ID;
  shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = STYLE;
  shadow.append(style);
  doc.documentElement.append(host);
  return shadow;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function removeBox(className: string): void {
  shadow?.querySelector(`.${className}`)?.remove();
}

export interface BannerTexts {
  title: string;
  text: string;
  open: string;
  hide: string;
  disclaimer: string;
}

/** Bannière discrète : n'ouvre jamais rien d'elle-même, se ferme avec Échap. */
export function showBanner(doc: Document, texts: BannerTexts, onOpen: () => void): void {
  const ui = root(doc);
  removeBox('banner');
  const box = el(doc, 'section', 'box banner');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', texts.title);
  const open = el(doc, 'button', 'primary', texts.open);
  open.type = 'button';
  const hide = el(doc, 'button', '', texts.hide);
  hide.type = 'button';
  const row = el(doc, 'div', 'row');
  row.append(open, hide);
  box.append(
    el(doc, 'p', 'title', texts.title),
    el(doc, 'p', 'text', texts.text),
    el(doc, 'p', 'small', texts.disclaimer),
    row,
  );
  open.addEventListener('click', onOpen);
  hide.addEventListener('click', () => {
    box.remove();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') box.remove();
  });
  ui.append(box);
}

export function updateBannerText(text: string): void {
  const node = shadow?.querySelector('.banner .text');
  if (node) node.textContent = text;
}

export function hideBanner(): void {
  removeBox('banner');
}

/** Note près du bouton de validation : rappelle que c'est à la personne de cliquer. */
export function showValidateNote(doc: Document, title: string, text: string, close: string): void {
  const ui = root(doc);
  removeBox('note');
  const box = el(doc, 'section', 'box note');
  box.setAttribute('role', 'status');
  const button = el(doc, 'button', '', close);
  button.type = 'button';
  button.addEventListener('click', () => {
    box.remove();
  });
  const row = el(doc, 'div', 'row');
  row.append(button);
  box.append(el(doc, 'p', 'title', title), el(doc, 'p', 'text', text), row);
  ui.append(box);
}

export function hideValidateNote(): void {
  removeBox('note');
}
