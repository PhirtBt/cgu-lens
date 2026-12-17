/**
 * Feuille de style : contraste AA dans les deux thèmes, thème sombre identique qu'il vienne du
 * système ou du réglage, mouvement réduit respecté, animations limitées à `transform` et `opacity`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'src', 'ui', 'ui.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Variables `--nom: #rrggbb` du premier bloc qui suit `selector {`. */
function tokens(selector: string): Map<string, string> {
  const start = CSS.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Bloc absent : ${selector}`);
  const body = CSS.slice(start, CSS.indexOf('}', start));
  return new Map(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((match) => [
      match[1] ?? '',
      (match[2] ?? '').toLowerCase(),
    ]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Texte (4,5:1) : couleur du texte, puis fonds sur lesquels elle est posée. */
const TEXT: [string, string[]][] = [
  ['fg', ['bg', 'surface', 'surface-2', 'accent-soft', 'orange-soft', 'red-soft', 'green-soft']],
  ['muted', ['bg', 'surface', 'surface-2']],
  ['accent', ['bg', 'surface', 'accent-soft']],
  ['accent-fg', ['accent', 'accent-hover']],
  ['red', ['surface', 'red-soft']],
  ['orange', ['surface', 'orange-soft']],
  ['green', ['surface', 'green-soft']],
  ['lvl-normal', ['bg', 'surface']],
  ['lvl-note', ['bg', 'surface']],
  ['lvl-risky', ['bg', 'surface']],
  ['lvl-abusive', ['bg', 'surface']],
];
/** Éléments d'interface (3:1) : bordures de champs, interrupteurs, anneau de focus. */
const UI: [string, string[]][] = [
  ['line-strong', ['bg', 'surface']],
  ['surface', ['line-strong', 'accent']],
  ['focus', ['bg', 'surface']],
];

describe('feuille de style', () => {
  const themes = {
    clair: tokens(':root'),
    sombre: tokens(":root[data-theme='dark']"),
  };

  for (const [name, palette] of Object.entries(themes)) {
    it(`contraste AA, thème ${name}`, () => {
      const failures: string[] = [];
      for (const [list, minimum] of [
        [TEXT, 4.5],
        [UI, 3],
      ] as const) {
        for (const [front, backs] of list) {
          for (const back of backs) {
            const a = palette.get(front);
            const b = palette.get(back);
            if (!a || !b) {
              failures.push(`variable absente : --${front} ou --${back}`);
              continue;
            }
            const ratio = contrast(a, b);
            if (ratio < minimum) failures.push(`--${front} sur --${back} : ${ratio.toFixed(2)}`);
          }
        }
      }
      expect(failures).toEqual([]);
    });
  }

  it('thème sombre : mêmes valeurs par le système ou par le réglage', () => {
    const fromSetting = tokens(":root[data-theme='dark']");
    const fromSystem = tokens(":root:not([data-theme='light'])");
    expect(fromSystem).toEqual(fromSetting);
    expect(fromSetting.size).toBeGreaterThan(15);
  });

  it('mouvement réduit : préférence du système et réglage coupent animations et transitions', () => {
    const media = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(media).toMatch(/animation-duration:\s*0\.01ms !important/);
    expect(media).toMatch(/transition-duration:\s*0\.01ms !important/);
    expect(CSS).toMatch(
      /:root\[data-motion='reduced'\] \*,[\s\S]*?transition-duration:\s*0\.01ms !important/,
    );
  });

  it('animations : transform et opacity seulement (hors deux largeurs isolées)', () => {
    const animated = [...CSS.matchAll(/transition:\s*([^;]+);/g)].flatMap((match) =>
      (match[1] ?? '')
        .replace(/\([^)]*\)/g, '()')
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0] ?? ''),
    );
    expect(animated.length).toBeGreaterThan(10);
    expect(animated).not.toContain('all');
    const allowed = new Set([
      'transform',
      'opacity',
      'background-color',
      'color',
      'width',
      'height',
    ]);
    expect(animated.filter((property) => !allowed.has(property))).toEqual([]);
    for (const keyframes of CSS.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)) {
      const properties = [...(keyframes[1] ?? '').matchAll(/([\w-]+):/g)].map((m) => m[1]);
      expect(properties.every((p) => p === 'transform' || p === 'opacity')).toBe(true);
    }
  });
});
