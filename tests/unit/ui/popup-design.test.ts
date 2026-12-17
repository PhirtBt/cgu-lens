/**
 * Pop-up sur la page : contraste AA calculé avec les constantes qui fabriquent sa feuille.
 *
 * Le verre est translucide : le pire cas est le haut du verre (le plus clair) posé sur une page
 * blanche, avec le reflet blanc et la lueur du niveau à leur maximum. On vérifie aussi une page
 * noire, le repli opaque sans `backdrop-filter`, le bouton « Minimum » à chaque niveau et le menu.
 */
import { describe, expect, it } from 'vitest';
import {
  GLASS,
  LEVEL_COLORS,
  MINIMUM_BASE,
  MIX,
  POPUP_BASE,
  POPUP_CSS,
} from '../../../src/content/popup-style';

type Rgb = readonly [number, number, number];

function hex(value: string): Rgb {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((index) =>
    parseInt(value.slice(index, index + 2), 16),
  );
  return [r, g, b];
}

/** `top` à `percent` % d'opacité posé sur `under` (ou mélange sRGB de deux couleurs). */
function over(top: Rgb, percent: number, under: Rgb): Rgb {
  const a = percent / 100;
  const mix = (i: 0 | 1 | 2) => a * top[i] + (1 - a) * under[i];
  return [mix(0), mix(1), mix(2)];
}

function luminance([r, g, b]: Rgb): number {
  const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const LEVELS = Object.entries(LEVEL_COLORS).map(([name, color]) => [name, hex(color)] as const);
const FG = hex(POPUP_BASE.fg);
const MUTED = hex(POPUP_BASE.muted);

/** Fond le plus clair sous le texte : haut du verre + reflet + lueur du niveau `glow`. */
function glassUnder(page: Rgb, glow: Rgb): Rgb {
  const top = over(GLASS.top.rgb, GLASS.top.alpha, page);
  return over(glow, MIX.glow, over(WHITE, MIX.sheen, top));
}

/** Toutes les combinaisons page × lueur du niveau, avec une étiquette pour le message d'échec. */
function backdrops(): [string, Rgb][] {
  return [WHITE, BLACK].flatMap((page) =>
    LEVELS.map(
      ([level, glow]) =>
        [
          `page ${page === WHITE ? 'blanche' : 'noire'}, lueur ${level}`,
          glassUnder(page, glow),
        ] as [string, Rgb],
    ),
  );
}

function failures(checks: [string, number, number][]): string[] {
  return checks
    .filter(([, ratio, minimum]) => ratio < minimum)
    .map(([label, ratio, minimum]) => `${label} : ${ratio.toFixed(2)} < ${String(minimum)}`);
}

describe('pop-up : contraste AA', () => {
  it('titre et textes secondaires lisibles sur le verre, page blanche ou noire', () => {
    const checks = backdrops().flatMap(([label, back]): [string, number, number][] => [
      [`titre (${label})`, contrast(FG, back), 4.5],
      [`texte secondaire (${label})`, contrast(MUTED, back), 4.5],
      [`bouton fermer (${label})`, contrast(MUTED, over(WHITE, MIX.buttonVeil, back)), 4.5],
      [`bouton texte (${label})`, contrast(FG, over(WHITE, MIX.buttonVeil, back)), 4.5],
    ]);
    expect(failures(checks)).toEqual([]);
  });

  it('mots-clés : texte teinté lisible sur sa pastille, quel que soit le niveau de la fenêtre', () => {
    const checks = backdrops().flatMap(([label, back]) =>
      LEVELS.map(([chip, color]): [string, number, number] => {
        const text = over(color, MIX.chipText, WHITE);
        return [`mot-clé ${chip} (${label})`, contrast(text, over(color, MIX.chipTint, back)), 4.5];
      }),
    );
    expect(failures(checks)).toEqual([]);
  });

  it('repli opaque sans flou : texte, mots-clés et menu', () => {
    const bg = hex(POPUP_BASE.bg);
    const menu = hex(POPUP_BASE.menu);
    const checks: [string, number, number][] = [
      ['titre', contrast(FG, bg), 4.5],
      ['texte secondaire', contrast(MUTED, bg), 4.5],
      ['menu Détails', contrast(FG, menu), 4.5],
      ...LEVELS.map(([chip, color]): [string, number, number] => [
        `mot-clé ${chip}`,
        contrast(over(color, MIX.chipText, WHITE), over(color, MIX.chipTint, bg)),
        4.5,
      ]),
    ];
    expect(failures(checks)).toEqual([]);
  });

  it('« Minimum » : libellé lisible sur le dégradé teinté de chaque niveau', () => {
    const checks = LEVELS.flatMap(([level, color]): [string, number, number][] => [
      [
        `Minimum ${level}, haut`,
        contrast(FG, over(color, MIX.minimumTop, hex(MINIMUM_BASE.top))),
        4.5,
      ],
      [
        `Minimum ${level}, bas`,
        contrast(FG, over(color, MIX.minimumBottom, hex(MINIMUM_BASE.bottom))),
        4.5,
      ],
    ]);
    expect(failures(checks)).toEqual([]);
  });

  it('anneau de focus visible (3:1) sur le verre et sur le menu', () => {
    const focus = hex(POPUP_BASE.focus);
    const checks: [string, number, number][] = [
      ...backdrops().map(([label, back]): [string, number, number] => [
        `focus (${label})`,
        contrast(focus, back),
        3,
      ]),
      ['focus sur le menu', contrast(focus, hex(POPUP_BASE.menu)), 3],
    ];
    expect(failures(checks)).toEqual([]);
  });
});

describe('pop-up : feuille fabriquée avec ces constantes', () => {
  it('le verre, la lueur, le reflet et les mots-clés utilisent les valeurs vérifiées', () => {
    expect(POPUP_CSS).toContain(`rgb(${GLASS.top.rgb.join(' ')} / ${String(GLASS.top.alpha)}%)`);
    expect(POPUP_CSS).toContain(`var(--c) ${String(MIX.glow)}%, transparent`);
    expect(POPUP_CSS).toContain(`rgb(255 255 255 / ${String(MIX.sheen)}%), transparent`);
    expect(POPUP_CSS).toContain(`var(--c) ${String(MIX.chipText)}%, #ffffff`);
    expect(POPUP_CSS).toContain(`var(--c) ${String(MIX.chipTint)}%, transparent`);
    expect(POPUP_CSS).toContain(`--muted: ${POPUP_BASE.muted}`);
    expect(POPUP_CSS).toContain(`background: ${POPUP_BASE.menu}`);
  });

  it('repli opaque si backdrop-filter manque', () => {
    expect(POPUP_CSS).toMatch(
      /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{\s*\.pop \{ background: #070d1f; \}/,
    );
  });

  it('mouvement réduit : préférence du système et réglage coupent tout', () => {
    expect(POPUP_CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.pop, \.pop \*, \.pop \*::before, \.pop \*::after \{ animation: none !important; transition: none !important; \}/,
    );
    expect(POPUP_CSS).toMatch(
      /\.pop\.reduced, \.pop\.reduced \*[^{]*\{\s*animation: none !important; transition: none !important;/,
    );
  });

  it('animations en boucle : transform et opacity seulement (compositeur, 60 i/s)', () => {
    const keyframes = [...POPUP_CSS.matchAll(/@keyframes ([\w-]+) \{([^\n]*)\}\n/g)];
    expect(keyframes.length).toBeGreaterThanOrEqual(6);
    for (const [, name, body] of keyframes) {
      const properties = [...(body ?? '').matchAll(/([\w-]+):/g)].map((m) => m[1]);
      expect({
        name,
        properties: properties.filter((p) => p !== 'transform' && p !== 'opacity'),
      }).toEqual({ name, properties: [] });
    }
  });
});
