/**
 * « Masquer le bandeau » : cache le bandeau de consentement à l'affichage seulement, et rend le
 * défilement de la page. Rien n'est cliqué, rien n'est accepté ni enregistré : le site ne reçoit
 * aucun choix (il peut réafficher son bandeau à la page suivante).
 *
 * Les styles sont posés par le CSSOM (`style.setProperty`, jamais d'attribut `style` ni de
 * feuille insérée : la politique de sécurité du site ne s'y oppose pas), mémorisés et rétablis à
 * l'identique par « Réafficher ».
 *
 * Limites : un mur de cookies qui ne charge pas le contenu avant un choix reste vide ; un site
 * qui bloque la page par script peut la rebloquer.
 */
import { cmpForFrameUrl } from './cmp';
import { scanConsent, type ScanOptions } from './consent';
import { UI_HOST_ID, isHiddenDeep, querySelectorAllDeep } from '../shared/dom';

interface SavedStyle {
  element: Element;
  property: string;
  value: string;
  priority: string;
}

export interface HideReport {
  /** Bandeaux et voiles masqués. */
  hidden: number;
  /** Défilement ou clics de la page débloqués. */
  unlocked: boolean;
}

function styleOf(element: Element): CSSStyleDeclaration | null {
  const style = (element as Partial<HTMLElement>).style;
  return style && typeof style.setProperty === 'function' ? style : null;
}

/** Voile plein écran sans contenu propre (fond sombre posé sous le bandeau). */
function isBackdrop(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view || element.id === UI_HOST_ID) return false;
  const style = view.getComputedStyle(element);
  if (style.position !== 'fixed' || isHiddenDeep(element)) return false;
  const rect = element.getBoundingClientRect();
  const covers =
    rect.width >= view.innerWidth * 0.9 && rect.height >= view.innerHeight * 0.9 && rect.width > 0;
  if (!covers) return false;
  const text = element.textContent.replace(/\s+/g, ' ').trim();
  return text.length < 40 && element.querySelector('main, article, nav, header, footer') === null;
}

export class BannerHider {
  private saved: SavedStyle[] = [];
  /** Éléments qui n'avaient pas d'attribut `style` : il est retiré au rétablissement. */
  private bare = new Set<Element>();

  active(): boolean {
    return this.saved.length > 0;
  }

  private set(element: Element, property: string, value: string): void {
    const style = styleOf(element);
    if (!style) return;
    if (style.getPropertyValue(property) === value && style.getPropertyPriority(property)) return;
    if (!element.hasAttribute('style')) this.bare.add(element);
    this.saved.push({
      element,
      property,
      value: style.getPropertyValue(property),
      priority: style.getPropertyPriority(property),
    });
    style.setProperty(property, value, 'important');
  }

  /** Masque les bandeaux visibles et rend la page utilisable. Ne clique jamais. */
  hide(doc: Document, options: ScanOptions = {}): HideReport {
    const view = doc.defaultView;
    let hidden = 0;
    const scan = scanConsent(doc, options);
    for (const container of scan.containers) {
      if (container.element === doc.body || isHiddenDeep(container.element)) continue;
      this.set(container.element, 'display', 'none');
      hidden++;
    }
    // Cadre d'un outil de consentement hébergé ailleurs (Sourcepoint, TrustArc).
    for (const frame of querySelectorAllDeep(doc.documentElement, 'iframe[src]', {})) {
      if (cmpForFrameUrl(frame.getAttribute('src') ?? '') && !isHiddenDeep(frame)) {
        this.set(frame, 'display', 'none');
        hidden++;
      }
    }
    if (hidden === 0) return { hidden: 0, unlocked: false };
    // Voiles plein écran laissés hors du bandeau.
    for (const element of Array.from(doc.body.children)) {
      if (isBackdrop(element)) {
        this.set(element, 'display', 'none');
        hidden++;
      }
    }
    let unlocked = false;
    if (view) {
      for (const element of [doc.documentElement, doc.body]) {
        const style = view.getComputedStyle(element);
        if (style.overflow === 'hidden' || style.overflowY === 'hidden') {
          this.set(element, 'overflow', 'visible');
          this.set(element, 'overflow-y', 'visible');
          unlocked = true;
        }
        if (style.pointerEvents === 'none') {
          this.set(element, 'pointer-events', 'auto');
          unlocked = true;
        }
        if (element === doc.body && style.position === 'fixed') {
          this.set(element, 'position', 'static');
          unlocked = true;
        }
      }
    }
    return { hidden, unlocked };
  }

  /** Rétablit exactement les styles d'origine, dans l'ordre inverse. */
  show(): void {
    for (const saved of this.saved.reverse()) {
      const style = styleOf(saved.element);
      if (!style) continue;
      if (saved.value === '') style.removeProperty(saved.property);
      else style.setProperty(saved.property, saved.value, saved.priority);
    }
    for (const element of this.bare) {
      if (styleOf(element)?.length === 0) element.removeAttribute('style');
    }
    this.saved = [];
    this.bare.clear();
  }
}
