/**
 * Marques visibles dans la page : contour bleu autour de chaque case décochée par l'extension,
 * contour vert pointillé autour du bouton que la personne doit cliquer elle-même.
 * Seules les propriétés `outline` et `outline-offset` de l'élément sont modifiées, et leur
 * valeur d'origine est rétablie à l'annulation.
 */
const saved = new Map<HTMLElement, { outline: string; offset: string; priority: string }>();
/** Élément réellement marqué pour chaque case ou bouton (rétabli à l'identique). */
const targets = new WeakMap<Element, HTMLElement>();

/** Une case personnalisée est souvent masquée : on marque alors son libellé ou son parent. */
export function visibleTarget(element: Element): HTMLElement | null {
  const view = element.ownerDocument.defaultView;
  const html = element as HTMLElement;
  const rect = element.getBoundingClientRect();
  const style = view?.getComputedStyle(element);
  const hidden =
    rect.width < 4 || rect.height < 4 || style?.opacity === '0' || style?.visibility === 'hidden';
  if (!hidden) return html;
  const label = element.closest('label');
  if (label) return label;
  return element.parentElement;
}

function mark(element: Element, outline: string): void {
  const target = targets.get(element) ?? visibleTarget(element);
  if (!target) return;
  targets.set(element, target);
  if (!saved.has(target)) {
    saved.set(target, {
      outline: target.style.getPropertyValue('outline'),
      offset: target.style.getPropertyValue('outline-offset'),
      priority: target.style.getPropertyPriority('outline'),
    });
  }
  target.style.setProperty('outline', outline, 'important');
  target.style.setProperty('outline-offset', '2px', 'important');
}

export function markChanged(element: Element): void {
  mark(element, '3px solid #1d4ed8');
}

export function markValidate(element: Element): void {
  mark(element, '3px dashed #15803d');
}

export function unmark(element: Element): void {
  const target = targets.get(element);
  if (!target) return;
  targets.delete(element);
  const previous = saved.get(target);
  if (!previous) return;
  if (previous.outline) target.style.setProperty('outline', previous.outline, previous.priority);
  else target.style.removeProperty('outline');
  if (previous.offset) target.style.setProperty('outline-offset', previous.offset);
  else target.style.removeProperty('outline-offset');
  saved.delete(target);
}
