/**
 * Micro-interactions de l'interface, sans bibliothèque. Les animations ne touchent que `transform`
 * et `opacity` (pas de recalcul de mise en page, 60 images par seconde), sauf la largeur du champ
 * de recherche et de l'indicateur des filtres, deux éléments isolés.
 *
 * Mouvement réduit (préférence du système, ou réglage « Animations : réduites ») : les effets
 * décoratifs sont coupés (aimant, inclinaison, vague, scintillement). Les indications d'état
 * restent, sans déplacement : remplissage de l'appui long, progression.
 */
import type { Motion, Theme } from '../shared/settings';
import { append, h } from './dom';

// --- Préférences -----------------------------------------------------------------------------

/** Applique le thème et le réglage d'animations à la racine du document. */
export function applyAppearance(root: HTMLElement, appearance: { theme: Theme; motion: Motion }) {
  root.dataset.theme = appearance.theme;
  root.dataset.motion = appearance.motion;
}

function media(query: string): boolean {
  return 'matchMedia' in window && window.matchMedia(query).matches;
}

export function reducedMotion(): boolean {
  return (
    document.documentElement.dataset.motion === 'reduced' ||
    media('(prefers-reduced-motion: reduce)')
  );
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

// --- Bouton magnétique (« Minimum ») ----------------------------------------------------------

/**
 * Le bouton glisse de quelques pixels vers la souris quand elle s'en approche dans `area`. Rien
 * au toucher ni au clavier : la cible ne bouge que pour un pointeur de souris.
 */
export function magnetic(target: HTMLElement, area: HTMLElement, reach = 48, max = 6): void {
  const reset = () => {
    target.style.transform = '';
  };
  area.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || reducedMotion()) {
      reset();
      return;
    }
    const box = target.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    if (Math.abs(dx) > box.width / 2 + reach || Math.abs(dy) > box.height / 2 + reach) {
      reset();
      return;
    }
    target.style.transform = `translate(${String(clamp(dx * 0.2, max))}px, ${String(clamp(dy * 0.3, max))}px)`;
  });
  area.addEventListener('pointerleave', reset);
}

// --- Inclinaison selon la vitesse (cartes de risque) -----------------------------------------

/** La carte s'incline légèrement dans le sens et selon la vitesse du pointeur, puis se redresse. */
export function velocityTilt(card: HTMLElement, maxDegrees = 3): void {
  let last: { x: number; y: number; time: number } | null = null;
  let settle = 0;
  const reset = () => {
    card.style.transform = '';
  };
  card.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || reducedMotion()) return;
    if (last) {
      const elapsed = Math.max(8, event.timeStamp - last.time);
      const vx = (event.clientX - last.x) / elapsed;
      const vy = (event.clientY - last.y) / elapsed;
      const rotateY = clamp(vx * 2.5, maxDegrees).toFixed(2);
      const rotateX = clamp(-vy * 2.5, maxDegrees).toFixed(2);
      card.style.transform = `perspective(800px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    }
    last = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    window.clearTimeout(settle);
    settle = window.setTimeout(reset, 90);
  });
  card.addEventListener('pointerleave', () => {
    last = null;
    reset();
  });
}

// --- Appui long pour confirmer (révoquer, supprimer) ------------------------------------------

export interface HoldLabels {
  label: string;
  /** Consigne, lue par les lecteurs d'écran et affichée après un clic trop court. */
  hint: string;
  /** Consigne du repli en deux clics (activation sans appui, par une aide technique). */
  again: string;
}

export const HOLD_MS = 1200;

/**
 * Bouton à maintenir enfoncé (souris, toucher, Entrée ou Espace) : l'action n'a lieu qu'au bout
 * de `duration`. Relâcher ou sortir du bouton annule. Une activation sans appui (aide technique)
 * demande un second clic dans les 5 secondes.
 */
export function holdButton(
  labels: HoldLabels,
  onConfirm: () => void,
  className = '',
  duration = HOLD_MS,
): HTMLButtonElement {
  const hint = h('span', { class: 'hold-hint visually-hidden' }, labels.hint);
  const control = h(
    'button',
    { class: `hold ${className}`.trim(), attrs: { type: 'button' } },
    h('span', { class: 'hold-label' }, labels.label),
    hint,
  );
  control.style.setProperty('--hold-ms', `${String(duration)}ms`);
  let timer = 0;
  let tipTimer = 0;
  let armed = false;
  let started = 0;
  const showTip = (text: string) => {
    hint.textContent = text;
    hint.classList.remove('visually-hidden');
    hint.classList.add('hold-tip');
    window.clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => {
      armed = false;
      hint.textContent = labels.hint;
      hint.classList.add('visually-hidden');
      hint.classList.remove('hold-tip');
    }, 2500);
  };
  const confirm = () => {
    control.classList.remove('holding');
    control.classList.add('confirmed');
    onConfirm();
  };
  const start = () => {
    if (control.classList.contains('holding')) return;
    started = performance.now();
    control.classList.add('holding');
    timer = window.setTimeout(confirm, duration);
  };
  const cancel = () => {
    if (!control.classList.contains('holding')) return;
    window.clearTimeout(timer);
    control.classList.remove('holding');
    if (performance.now() - started < duration) showTip(labels.hint);
  };
  control.addEventListener('pointerdown', (event) => {
    if (event.button === 0) start();
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur'] as const) {
    control.addEventListener(type, cancel);
  }
  control.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) start();
  });
  control.addEventListener('keyup', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    cancel();
  });
  control.addEventListener('click', (event) => {
    // Clic de souris ou de clavier : seul l'appui long compte.
    if (event.detail !== 0 || control.classList.contains('confirmed')) return;
    if (armed) {
      armed = false;
      confirm();
      return;
    }
    armed = true;
    showTip(labels.again);
  });
  return control;
}

// --- Bouton qui devient barre de progression ---------------------------------------------------

/**
 * À la place du bouton qui a lancé l'action, même forme : une barre de progression (`value`
 * entre 0 et 1) ou une progression indéterminée (`null`).
 */
export function progressButton(text: string, value: number | null, className = ''): HTMLElement {
  const bar = h(
    'div',
    {
      class: `progress-button ${className}${value === null ? ' indeterminate' : ''}`.trim(),
      attrs: {
        role: 'progressbar',
        'aria-label': text,
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      },
    },
    h('span', { class: 'progress-label' }, text),
  );
  if (value !== null) {
    const ratio = Math.max(0, Math.min(1, value));
    bar.style.setProperty('--progress', String(ratio));
    bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }
  return bar;
}

// --- Squelette pendant la lecture --------------------------------------------------------------

export function skeleton(lines = 3): HTMLElement {
  const box = h('div', { class: 'skeleton', attrs: { 'aria-hidden': 'true' } });
  for (let index = 0; index < lines; index += 1) append(box, h('span', { class: 'skeleton-line' }));
  return box;
}

/** Contenus déjà révélés : l'apparition (« handoff ») ne se joue qu'une fois par élément. */
const revealed = new Set<string>();

export function revealOnce(element: HTMLElement, key: string): void {
  if (revealed.has(key)) return;
  revealed.add(key);
  element.classList.add('handoff');
}

// --- Pastilles de filtre : indicateur qui glisse -----------------------------------------------

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const glides = new Map<string, Box>();

function placeGlide(indicator: HTMLElement, box: Box): void {
  indicator.style.transform = `translate(${String(box.x)}px, ${String(box.y)}px)`;
  indicator.style.width = `${String(box.width)}px`;
  indicator.style.height = `${String(box.height)}px`;
}

/**
 * Ajoute à un groupe de pastilles (`aria-pressed`) un indicateur qui glisse de l'ancienne
 * pastille active à la nouvelle, même si le groupe a été reconstruit entre-temps.
 */
export function glidePills(group: HTMLElement, key: string): void {
  const indicator = h('span', { class: 'pill-glide', attrs: { 'aria-hidden': 'true' } });
  group.prepend(indicator);
  const previous = glides.get(key);
  if (previous) placeGlide(indicator, previous);
  requestAnimationFrame(() => {
    const active = group.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) return;
    const next = {
      x: active.offsetLeft,
      y: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    };
    if (previous) indicator.classList.add('moving');
    placeGlide(indicator, next);
    glides.set(key, next);
    group.classList.add('glide-ready');
  });
}

// --- Menu qui s'ouvre depuis son bouton --------------------------------------------------------

export interface MenuItem {
  label: string;
  run: () => void;
}

let closeOpenMenu: (() => void) | null = null;

/**
 * Bouton « ⋯ » et son menu : le menu s'ouvre vers le côté où il y a de la place et grandit
 * depuis le coin du bouton. Flèches, Échap, Tab et clic extérieur le referment.
 */
export function menuButton(label: string, items: readonly MenuItem[]): HTMLElement {
  const trigger = h(
    'button',
    {
      class: 'menu-trigger',
      attrs: {
        type: 'button',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        'aria-label': label,
        title: label,
      },
    },
    '⋯',
  );
  const menu = h('div', { class: 'menu', attrs: { role: 'menu', 'aria-label': label } });
  menu.hidden = true;
  const entries = items.map((item) => {
    const entry = h(
      'button',
      { attrs: { type: 'button', role: 'menuitem', tabindex: '-1' } },
      item.label,
    );
    entry.addEventListener('click', () => {
      close();
      trigger.focus();
      item.run();
    });
    return entry;
  });
  append(menu, ...entries);
  const wrapper = h('div', { class: 'menu-wrap' }, trigger, menu);

  function onOutside(event: PointerEvent): void {
    if (event.target instanceof Node && wrapper.contains(event.target)) return;
    close();
  }
  function close(): void {
    menu.hidden = true;
    menu.classList.remove('open');
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    if (closeOpenMenu === close) closeOpenMenu = null;
  }
  function open(): void {
    closeOpenMenu?.();
    menu.hidden = false;
    const box = trigger.getBoundingClientRect();
    const right = box.left + box.width / 2 > window.innerWidth / 2;
    const up =
      box.bottom + menu.offsetHeight + 8 > window.innerHeight && box.top > menu.offsetHeight;
    menu.dataset.x = right ? 'right' : 'left';
    menu.dataset.y = up ? 'up' : 'down';
    trigger.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      menu.classList.add('open');
    });
    entries[0]?.focus();
    document.addEventListener('pointerdown', onOutside, true);
    closeOpenMenu = close;
  }
  trigger.addEventListener('click', () => {
    if (menu.hidden) open();
    else close();
  });
  menu.addEventListener('keydown', (event) => {
    const index = entries.findIndex((entry) => entry === document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      trigger.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      entries[(index + step + entries.length) % entries.length]?.focus();
    } else if (event.key === 'Tab') {
      close();
    }
  });
  return wrapper;
}

// --- Cœur liquide (points favorables) ----------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEART =
  'M12 21s-7.5-4.6-9.6-9.1C.9 8.6 2.9 4.5 6.6 4.5c2.1 0 3.6 1.1 4.4 2.6.8-1.5 2.3-2.6 4.4-2.6 3.7 0 5.7 4.1 4.2 7.4C19.5 16.4 12 21 12 21z';
/** Vague de période 24, deux périodes de large : glisser de 24 la fait boucler sans saut. */
const WAVE = 'M0 4Q6 0 12 4T24 4T36 4T48 4V30H0Z';
let heartCount = 0;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

/**
 * Cœur qui se remplit d'un liquide quand son conteneur est ouvert ou actif (`.filled` ou
 * `details[open]`, voir la feuille de style). Purement décoratif.
 */
export function liquidHeart(): SVGSVGElement {
  heartCount += 1;
  const clipId = `heart-clip-${String(heartCount)}`;
  const root = svg('svg', {
    class: 'liquid-heart',
    viewBox: '0 0 24 24',
    width: '16',
    height: '16',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const clip = svg('clipPath', { id: clipId });
  clip.append(svg('path', { d: HEART }));
  const defs = svg('defs', {});
  defs.append(clip);
  const level = svg('g', { class: 'liquid-level' });
  level.append(svg('path', { class: 'liquid-wave', d: WAVE }));
  const inside = svg('g', { 'clip-path': `url(#${clipId})` });
  inside.append(level);
  root.append(defs, inside, svg('path', { class: 'heart-outline', d: HEART }));
  return root;
}
