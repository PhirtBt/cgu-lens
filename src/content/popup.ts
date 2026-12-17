/**
 * Pop-up CGU Lens dans la page : un titre-verdict (2 à 4 mots), 1 à 3 mots-clés des vrais
 * problèmes, un seul gros bouton « Minimum » et un lien discret « Détails ». Rien d'autre.
 *
 * Shadow DOM fermé (le CSS et les scripts du site n'y entrent pas), aucun innerHTML : seulement
 * des nœuds créés et `textContent`. Le niveau se lit dans l'accent du verre, dans le titre et
 * dans un pictogramme de forme différente par niveau (jamais la couleur seule).
 * Les clics non fiables (émis par un script de la page) sont ignorés.
 */
import { pictogram } from '../verdict/pictogram';
import type { Level } from '../verdict/verdict';
import { POPUP_CSS } from './popup-style';
import { attachUi } from './ui-host';

export type PopupLevel = Level | 'pending';

export type PopupAction =
  /** Gros bouton « Minimum » (petit en fenêtre réduite). */
  | { kind: 'minimum' }
  | { kind: 'working' }
  | { kind: 'result'; text: string; undo: boolean; hide: boolean }
  | { kind: 'none' };

export interface PopupModel {
  level: PopupLevel;
  title: string;
  /** Nom du niveau, pour les lecteurs d'écran et l'info-bulle du pictogramme. */
  levelLabel: string;
  keywords: { text: string; level: Level }[];
  /** Mots-clés encore en lecture : emplacements animés (passage de relais). */
  keywordsPending: boolean;
  action: PopupAction;
  /** Ligne discrète sous l'action (bandeau masqué, PDF…), avec un bouton facultatif. */
  line: { text: string; button: 'show' | null } | null;
  /** Entrées du menu « Détails ». */
  menu: { hide: boolean };
  /** Verdict « normal » : une seule ligne, fenêtre réduite. */
  compact: boolean;
}

export interface PopupTexts {
  region: string;
  minimum: string;
  minimumHint: string;
  working: string;
  details: string;
  explain: string;
  registry: string;
  hide: string;
  show: string;
  undo: string;
  close: string;
}

export interface PopupHandlers {
  onMinimum: () => void;
  onUndo: () => void;
  onHide: () => void;
  onShow: () => void;
  onExplain: () => void;
  onRegistry: () => void;
  onClose: () => void;
}

function trusted(handler: () => void): (event: Event) => void {
  return (event) => {
    if (event.isTrusted) handler();
  };
}

export class Popup {
  private readonly root: ShadowRoot;
  private readonly box: HTMLElement;
  private readonly doc: Document;
  private menuOpen = false;
  /** Contenu remplacé à chaque rendu ; la lueur et le reflet restent (fondus continus). */
  private readonly content: HTMLElement;
  private shownKeywords: string[] = [];
  private menu: HTMLElement | null = null;
  private trigger: HTMLButtonElement | null = null;
  /** Point d'origine du menu (relatif au menu), gardé d'un rendu à l'autre. */
  private menuOrigin: { x: number; y: number } | null = null;
  private readonly reduced: boolean;
  private onOutside = (event: Event): void => {
    if (!event.composedPath().includes(this.root.host)) this.closeMenu();
  };

  constructor(
    doc: Document,
    private readonly texts: PopupTexts,
    private readonly handlers: PopupHandlers,
    options: { reducedMotion: boolean },
  ) {
    this.doc = doc;
    this.reduced = options.reducedMotion;
    // Shadow DOM fermé dédié, dans l'hôte commun de l'interface (ignoré par toutes les lectures).
    this.root = attachUi(doc);
    const style = doc.createElement('style');
    style.textContent = POPUP_CSS;
    this.root.append(style);
    this.box = doc.createElement('section');
    this.box.className = this.reduced ? 'pop reduced' : 'pop';
    this.box.tabIndex = -1;
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-label', texts.region);
    this.box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (this.menuOpen) this.closeMenu(true);
      else handlers.onClose();
    });
    const glow = this.el('div', 'glow');
    glow.setAttribute('aria-hidden', 'true');
    for (const level of ['pending', 'normal', 'note', 'risky', 'abusive'] as const) {
      glow.append(this.el('span', `g ${level}`));
    }
    const sheen = this.el('div', 'sheen');
    sheen.setAttribute('aria-hidden', 'true');
    this.content = this.el('div', 'content');
    this.box.append(glow, sheen, this.content);
    this.root.append(this.box);
    doc.addEventListener('pointerdown', this.onOutside, true);
  }

  focus(): void {
    this.box.focus();
  }

  /** La personne s'en sert : pointeur dessus ou focus dedans (pas de fermeture automatique). */
  engaged(): boolean {
    return this.box.matches(':hover') || this.root.activeElement !== null || this.menuOpen;
  }

  /** Élément hôte (tests : capture d'écran de la zone). */
  bounds(): DOMRect {
    return this.box.getBoundingClientRect();
  }

  remove(animated = true): void {
    this.doc.removeEventListener('pointerdown', this.onOutside, true);
    const done = () => {
      this.root.host.remove();
    };
    if (!animated || this.reduced) {
      done();
      return;
    }
    this.box.classList.add('leaving');
    setTimeout(done, 170);
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  private button(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const node = this.el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', trusted(onClick));
    return node;
  }

  render(model: PopupModel): void {
    // Un verdict qui arrive pendant que le menu est ouvert ne le referme pas sous le pointeur.
    const reopen = this.menuOpen;
    const focused = reopen ? this.focusedIndex() : -1;
    this.closeMenu();
    this.box.dataset.level = model.level;
    this.box.classList.toggle('compact', model.compact);
    this.box.setAttribute('aria-busy', String(model.level === 'pending'));

    const title = this.el('h2', 'title', model.title);
    title.id = 'cgu-lens-pop-title';
    const close = this.button('×', 'icon-button close', () => {
      this.handlers.onClose();
    });
    close.setAttribute('aria-label', this.texts.close);
    const head = this.el('header', 'head');
    head.append(pictogram(this.doc, model.level, model.levelLabel), title);

    const parts: Node[] = [head];
    if (!model.compact) {
      head.append(close);
      const chips = this.el('ul', 'chips');
      if (model.keywordsPending) {
        for (let i = 0; i < 2; i++) {
          const skeleton = this.el('li', 'chip skeleton');
          skeleton.setAttribute('aria-hidden', 'true');
          chips.append(skeleton);
        }
      } else {
        const texts = model.keywords.slice(0, 3).map((keyword) => keyword.text);
        // Les mots-clés n'apparaissent en fondu qu'à leur arrivée (relais après l'analyse).
        const fresh = texts.join('\n') !== this.shownKeywords.join('\n');
        for (const keyword of model.keywords.slice(0, 3)) {
          chips.append(
            this.el('li', `chip ${keyword.level}${fresh ? '' : ' settled'}`, keyword.text),
          );
        }
        this.shownKeywords = texts;
      }
      if (chips.childElementCount > 0) parts.push(chips);
      const action = this.renderAction(model);
      if (action) parts.push(action);
      if (model.line) parts.push(this.renderLine(model.line));
      parts.push(this.renderFoot(model));
    } else {
      const row = this.el('div', 'row');
      const action = this.renderAction(model);
      if (action) row.append(action);
      row.append(this.renderFoot(model), close);
      head.append(row);
    }
    this.content.replaceChildren(...parts);
    this.box.setAttribute('aria-labelledby', title.id);
    if (reopen) this.openMenu(Math.max(0, focused), true);
  }

  private renderAction(model: PopupModel): HTMLElement | null {
    const action = model.action;
    if (action.kind === 'none') return null;
    const wrap = this.el('div', 'action');
    wrap.setAttribute('aria-live', 'polite');
    if (action.kind === 'minimum' || action.kind === 'working') {
      const working = action.kind === 'working';
      const button = this.button(
        working ? this.texts.working : this.texts.minimum,
        model.compact ? 'minimum small' : 'minimum',
        () => {
          if (!working) this.handlers.onMinimum();
        },
      );
      button.title = this.texts.minimumHint;
      const hint = this.el('span', 'visually-hidden', this.texts.minimumHint);
      hint.id = 'cgu-lens-min-hint';
      button.setAttribute('aria-describedby', hint.id);
      if (working) button.setAttribute('aria-busy', 'true');
      const zone = this.el('div', 'magnet');
      zone.append(button, hint);
      if (!model.compact && !this.reduced) this.magnetic(button, zone);
      wrap.append(zone);
      return wrap;
    }
    const result = this.el('p', 'result');
    result.append(this.el('span', 'text', action.text));
    if (action.hide)
      result.append(this.button(this.texts.hide, 'text-button', this.handlers.onHide));
    if (action.undo)
      result.append(this.button(this.texts.undo, 'text-button', this.handlers.onUndo));
    wrap.append(result);
    return wrap;
  }

  private renderLine(line: NonNullable<PopupModel['line']>): HTMLElement {
    const node = this.el('p', 'line');
    node.append(this.el('span', '', line.text));
    if (line.button === 'show') {
      node.append(this.button(this.texts.show, 'text-button', this.handlers.onShow));
    }
    return node;
  }

  private renderFoot(model: PopupModel): HTMLElement {
    const foot = this.el('div', 'foot');
    const details = this.el('button', 'details', this.texts.details);
    details.type = 'button';
    details.setAttribute('aria-haspopup', 'menu');
    details.setAttribute('aria-expanded', 'false');
    const menu = this.el('div', 'menu');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const items: [string, () => void][] = [[this.texts.explain, this.handlers.onExplain]];
    if (model.menu.hide) items.push([this.texts.hide, this.handlers.onHide]);
    items.push([this.texts.registry, this.handlers.onRegistry]);
    for (const [text, run] of items) {
      const item = this.button(text, '', () => {
        this.closeMenu();
        run();
      });
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      menu.append(item);
    }
    details.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      if (this.menuOpen) {
        this.closeMenu(true);
        return;
      }
      // Menu né du point de clic : son origine de transformation suit le pointeur.
      menu.hidden = false;
      const box = menu.getBoundingClientRect();
      const x = event.clientX > 0 ? event.clientX - box.left : box.width;
      const y = event.clientY > 0 ? event.clientY - box.top : box.height;
      this.menuOrigin = { x: Math.round(x), y: Math.round(y) };
      this.openMenu(0, false);
    });
    menu.addEventListener('keydown', (event) => {
      const buttons = this.menuButtons();
      const index = this.focusedIndex();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        buttons[(index + step + buttons.length) % buttons.length]?.focus();
      } else if (event.key === 'Tab') {
        this.closeMenu();
      }
    });
    foot.append(details, menu);
    this.menu = menu;
    this.trigger = details;
    return foot;
  }

  private menuButtons(): HTMLButtonElement[] {
    return this.menu ? Array.from(this.menu.querySelectorAll('button')) : [];
  }

  /** Rang de l'entrée du menu qui a le focus, -1 sinon. */
  private focusedIndex(): number {
    const active = this.root.activeElement;
    return this.menuButtons().findIndex((button) => button === active);
  }

  /** Ouvre le menu « Détails » ; `settled` : rouvert après un nouveau rendu, sans animation. */
  private openMenu(focusIndex: number, settled: boolean): void {
    const menu = this.menu;
    if (!menu) return;
    menu.hidden = false;
    menu.classList.toggle('settled', settled);
    if (this.menuOrigin) {
      menu.style.setProperty('--ox', `${String(this.menuOrigin.x)}px`);
      menu.style.setProperty('--oy', `${String(this.menuOrigin.y)}px`);
    }
    this.menuOpen = true;
    this.trigger?.setAttribute('aria-expanded', 'true');
    const buttons = this.menuButtons();
    (buttons[focusIndex] ?? buttons[0])?.focus();
  }

  private closeMenu(focusTrigger = false): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    if (this.menu) this.menu.hidden = true;
    this.trigger?.setAttribute('aria-expanded', 'false');
    if (focusTrigger) this.trigger?.focus();
  }

  /** Bouton aimanté : il suit légèrement le pointeur dans sa zone (transform seulement). */
  private magnetic(button: HTMLElement, zone: HTMLElement): void {
    let frame = 0;
    zone.addEventListener('pointermove', (event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = zone.getBoundingClientRect();
        const dx = (event.clientX - (box.left + box.width / 2)) / (box.width / 2);
        const dy = (event.clientY - (box.top + box.height / 2)) / (box.height / 2);
        button.style.setProperty('--mx', `${(Math.max(-1, Math.min(1, dx)) * 6).toFixed(1)}px`);
        button.style.setProperty('--my', `${(Math.max(-1, Math.min(1, dy)) * 4).toFixed(1)}px`);
      });
    });
    zone.addEventListener('pointerleave', () => {
      cancelAnimationFrame(frame);
      button.style.setProperty('--mx', '0px');
      button.style.setProperty('--my', '0px');
    });
  }
}
