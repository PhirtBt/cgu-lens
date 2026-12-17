/**
 * Interface injectée dans la page : un hôte unique dont le Shadow DOM fermé isole nos styles, et
 * une note près du bouton de validation (Détails). Le pop-up a son propre Shadow DOM (popup.ts).
 * Aucun texte n'est inséré avec innerHTML : uniquement des nœuds créés et `textContent`.
 */
import { attachUi } from './ui-host';

const STYLE = `
:host { all: initial; }
.box { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 360px;
  font: 14px/1.45 system-ui, sans-serif; color: #102a43; background: #fff; border: 2px solid #1d4ed8;
  border-radius: 10px; padding: 12px 14px; box-shadow: 0 6px 24px rgba(0,0,0,.25); }
.box.note { left: 16px; right: auto; border-color: #15803d; }
.title { font-weight: 700; margin: 0 0 4px; }
.text { margin: 0 0 8px; }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
button { font: inherit; border-radius: 6px; padding: 4px 10px; cursor: pointer;
  border: 1px solid #1d4ed8; background: #fff; color: #1d4ed8; }
button.primary { background: #1d4ed8; color: #fff; }
button:focus-visible { outline: 3px solid #f59e0b; outline-offset: 2px; }
@media (prefers-color-scheme: dark) {
  .box { background: #111827; color: #f3f4f6; border-color: #60a5fa; }
  .box.note { border-color: #4ade80; }
  button { background: #111827; color: #93c5fd; border-color: #60a5fa; }
  button.primary { background: #2563eb; color: #fff; }
}`;

let shadow: ShadowRoot | null = null;

function root(doc: Document): ShadowRoot {
  if (shadow?.host.isConnected) return shadow;
  shadow = attachUi(doc);
  const style = doc.createElement('style');
  style.textContent = STYLE;
  shadow.append(style);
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
