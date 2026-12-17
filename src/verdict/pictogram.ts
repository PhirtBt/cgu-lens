/**
 * Pictogramme sobre du niveau : une forme différente par niveau (cercle coché, cercle « i »,
 * triangle, octogone), pour que la couleur ne soit jamais le seul indicateur.
 */
import type { Level } from './verdict';

export const PICTOGRAMS: Record<Level | 'pending', string[]> = {
  pending: ['M12 3a9 9 0 1 0 9 9'],
  normal: ['M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18', 'M8 12.5l2.6 2.6L16 9.5'],
  note: ['M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18', 'M12 11v6', 'M12 7.5v.5'],
  risky: ['M12 3.5L21.5 20h-19z', 'M12 10v4.5', 'M12 17.2v.3'],
  abusive: ['M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z', 'M12 7.5v6', 'M12 16.5v.5'],
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Crée le pictogramme (SVG en nœuds, sans innerHTML), avec son nom accessible. */
export function pictogram(doc: Document, level: Level | 'pending', label: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pict');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const title = doc.createElementNS(SVG_NS, 'title');
  title.textContent = label;
  svg.append(title);
  for (const d of PICTOGRAMS[level]) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
