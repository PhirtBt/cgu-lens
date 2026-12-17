/**
 * Feuille du pop-up, appliquée dans son Shadow DOM fermé (le CSS du site n'y entre pas).
 *
 * Verre liquide sur bleu marine très foncé : surface translucide, flou d'arrière-plan, reflet et
 * bord lumineux fin. Le niveau du verdict ne change que l'accent : quatre calques de lueur (un
 * par niveau) se relaient en fondu d'opacité, propriété traitée par le compositeur (60 i/s).
 * Repli opaque si `backdrop-filter` manque ; animations coupées en mouvement réduit.
 * Les constantes ci-dessous fabriquent la feuille : tests/unit/ui/popup-design.test.ts recalcule
 * le contraste avec elles, verre posé sur une page blanche ou noire.
 */
export const LEVEL_COLORS = {
  normal: '#7aa7ff',
  note: '#22d3ee',
  risky: '#fbbf24',
  abusive: '#ff4d6d',
  pending: '#9fb3d9',
} as const;

/** Fond de base (identique à tous les niveaux), texte, menu et anneau de focus. */
export const POPUP_BASE = {
  bg: '#070d1f',
  fg: '#eef4ff',
  muted: '#cad5ea',
  menu: '#0c1630',
  focus: '#fde68a',
} as const;

/** Verre : dégradé du haut (plus clair) vers le bas, opacités en pourcentage. */
export const GLASS = {
  top: { rgb: [18, 30, 64], alpha: 92 },
  bottom: { rgb: [7, 13, 31], alpha: 93 },
} as const;

/** Dosages en pourcentage : reflet blanc, lueur de niveau, teinte et texte des mots-clés, bouton. */
export const MIX = {
  sheen: 10,
  glow: 10,
  chipTint: 12,
  /** Part de la couleur du niveau dans le texte d'un mot-clé (le reste en blanc). */
  chipText: 40,
  /** Voile blanc sous le bouton de fermeture et les boutons texte. */
  buttonVeil: 6,
  minimumTop: 30,
  minimumBottom: 14,
} as const;

/** Fonds sombres du bouton Minimum (sous la teinte du niveau). */
export const MINIMUM_BASE = { top: '#0b1733', bottom: '#070d1f' } as const;

const rgba = ({ rgb, alpha }: { rgb: readonly number[]; alpha: number }): string =>
  `rgb(${rgb.join(' ')} / ${String(alpha)}%)`;

export const POPUP_CSS = `
:host { all: initial; }
.pop {
  --normal: ${LEVEL_COLORS.normal};
  --note: ${LEVEL_COLORS.note};
  --risky: ${LEVEL_COLORS.risky};
  --abusive: ${LEVEL_COLORS.abusive};
  --pending: ${LEVEL_COLORS.pending};
  --accent: var(--pending);
  --fg: ${POPUP_BASE.fg};
  --muted: ${POPUP_BASE.muted};
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --spring: cubic-bezier(0.3, 1.35, 0.5, 1);
  position: fixed; z-index: 2147483647; right: 20px; bottom: 20px;
  box-sizing: border-box; width: 316px; padding: 18px 18px 14px;
  border-radius: 24px; color: var(--fg);
  font: 15px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
  -webkit-font-smoothing: antialiased;
  background:
    linear-gradient(160deg, ${rgba(GLASS.top)}, ${rgba(GLASS.bottom)} 62%);
  backdrop-filter: blur(22px) saturate(160%);
  -webkit-backdrop-filter: blur(22px) saturate(160%);
  box-shadow: 0 24px 60px rgb(0 0 0 / 55%), inset 0 1px 0 rgb(255 255 255 / 14%);
  isolation: isolate;
  animation: enter 240ms var(--ease) both;
  outline: none;
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .pop { background: ${POPUP_BASE.bg}; }
}
.pop *, .pop *::before, .pop *::after { box-sizing: border-box; }
.pop[data-level='normal'] { --accent: var(--normal); }
.pop[data-level='note'] { --accent: var(--note); }
.pop[data-level='risky'] { --accent: var(--risky); }
.pop[data-level='abusive'] { --accent: var(--abusive); }
.pop.leaving { animation: leave 160ms var(--ease) both; }
@keyframes enter { from { opacity: 0; transform: translateY(14px) scale(0.97); } }
@keyframes leave { to { opacity: 0; transform: translateY(10px) scale(0.98); } }

/* Lueur et reflet : un calque par niveau, fondu d'opacité. */
.glow { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: -1; }
.g {
  position: absolute; inset: 0; border-radius: inherit; opacity: 0;
  transition: opacity 700ms var(--ease);
  box-shadow: inset 0 0 0 1px var(--c), 0 0 28px -6px var(--c), inset 0 0 22px -12px var(--c);
  background: radial-gradient(120% 70% at 12% 0%, color-mix(in srgb, var(--c) ${String(MIX.glow)}%, transparent), transparent 55%);
}
.g.normal { --c: var(--normal); }
.g.note { --c: var(--note); }
.g.risky { --c: var(--risky); }
.g.abusive { --c: var(--abusive); }
.g.pending { --c: var(--pending); }
.pop[data-level='normal'] .g.normal,
.pop[data-level='note'] .g.note,
.pop[data-level='risky'] .g.risky,
.pop[data-level='abusive'] .g.abusive { opacity: 1; }
/* Pendant l'analyse : les teintes se relaient doucement, puis la fenêtre se fixe. */
.pop[data-level='pending'] .g.pending { opacity: 0.6; }
.pop[data-level='pending'] .g.normal,
.pop[data-level='pending'] .g.note,
.pop[data-level='pending'] .g.risky { animation: cycle 3.6s ease-in-out infinite; }
.pop[data-level='pending'] .g.note { animation-delay: 1.2s; }
.pop[data-level='pending'] .g.risky { animation-delay: 2.4s; }
@keyframes cycle { 0%, 100% { opacity: 0; } 25%, 40% { opacity: 0.85; } 65% { opacity: 0; } }
.sheen {
  position: absolute; inset: 1px 1px auto 1px; height: 46%; border-radius: 23px 23px 40% 40%;
  background: linear-gradient(180deg, rgb(255 255 255 / ${String(MIX.sheen)}%), transparent);
  pointer-events: none; z-index: -1;
}

.head { display: flex; align-items: center; gap: 10px; }
.pict { flex: none; width: 22px; height: 22px; color: var(--accent); transition: color 500ms var(--ease); }
.pop[data-level='pending'] .pict { animation: spin 1.6s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.title {
  flex: 1; margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.25;
  color: var(--fg);
}
.icon-button {
  flex: none; width: 30px; height: 30px; border-radius: 50%; border: 0; padding: 0;
  display: grid; place-items: center; cursor: pointer;
  background: rgb(255 255 255 / ${String(MIX.buttonVeil)}%); color: var(--muted); font: 18px/1 system-ui, sans-serif;
  transition: background-color 150ms var(--ease), transform 150ms var(--ease);
}
.icon-button:hover { background: rgb(255 255 255 / 12%); color: var(--fg); }
.icon-button:active { transform: scale(0.92); }

.chips { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  --c: var(--accent);
  padding: 5px 11px; border-radius: 999px; font-size: 13.5px; font-weight: 600;
  color: color-mix(in srgb, var(--c) ${String(MIX.chipText)}%, #ffffff);
  background: color-mix(in srgb, var(--c) ${String(MIX.chipTint)}%, transparent);
  border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
  animation: chip-in 320ms var(--spring) both;
}
.chip.normal { --c: var(--normal); }
.chip.note { --c: var(--note); }
.chip.risky { --c: var(--risky); }
.chip.abusive { --c: var(--abusive); }
.chip:nth-child(2) { animation-delay: 60ms; }
.chip:nth-child(3) { animation-delay: 120ms; }
@keyframes chip-in { from { opacity: 0; transform: translateY(4px) scale(0.94); } }
.chip.settled { animation: none; }
.chip.skeleton {
  width: 96px; height: 28px; padding: 0; border-color: transparent; position: relative; overflow: hidden;
  background: rgb(255 255 255 / 8%); animation: none;
}
.chip.skeleton:nth-child(2) { width: 132px; }
.chip.skeleton::after {
  content: ''; position: absolute; inset: 0; transform: translateX(-100%);
  background: linear-gradient(90deg, transparent, rgb(255 255 255 / 14%), transparent);
  animation: shimmer 1.3s ease-in-out infinite;
}
@keyframes shimmer { to { transform: translateX(100%); } }

.action { margin-top: 16px; }
.magnet { padding: 6px; margin: -6px; }
.minimum {
  display: block; width: 100%; min-height: 52px; border-radius: 16px; cursor: pointer;
  font: 700 18px/1 system-ui, -apple-system, 'Segoe UI', sans-serif; letter-spacing: 0.01em;
  color: var(--fg);
  background: linear-gradient(180deg, color-mix(in srgb, var(--accent) ${String(MIX.minimumTop)}%, ${MINIMUM_BASE.top}), color-mix(in srgb, var(--accent) ${String(MIX.minimumBottom)}%, ${MINIMUM_BASE.bottom}));
  border: 1px solid color-mix(in srgb, var(--accent) 75%, transparent);
  box-shadow: 0 0 22px -4px color-mix(in srgb, var(--accent) 60%, transparent), inset 0 1px 0 rgb(255 255 255 / 18%);
  transform: translate(var(--mx, 0px), var(--my, 0px));
  transition: transform 260ms var(--spring), border-color 500ms var(--ease), box-shadow 500ms var(--ease), background 500ms var(--ease);
}
.minimum:hover { box-shadow: 0 0 30px -2px color-mix(in srgb, var(--accent) 75%, transparent), inset 0 1px 0 rgb(255 255 255 / 22%); }
.minimum:active { transform: translate(var(--mx, 0px), var(--my, 0px)) scale(0.97); }
.minimum[aria-busy='true'] { cursor: progress; }
.minimum.small { min-height: 34px; font-size: 14px; border-radius: 12px; width: auto; padding: 0 14px; }
.result { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0; font-weight: 600; }
.result .text { flex: 1; min-width: 150px; }
.text-button {
  border: 1px solid rgb(255 255 255 / 22%); background: rgb(255 255 255 / ${String(MIX.buttonVeil)}%); color: var(--fg);
  border-radius: 999px; padding: 6px 14px; font: 600 14px/1.2 system-ui, sans-serif; cursor: pointer;
  transition: background-color 150ms var(--ease), transform 150ms var(--ease);
}
.text-button:hover { background: rgb(255 255 255 / 12%); }
.text-button:active { transform: scale(0.96); }
.line { margin: 10px 0 0; color: var(--muted); font-size: 13.5px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.line .text-button { padding: 3px 10px; font-size: 13px; }

.foot { display: flex; justify-content: flex-end; margin-top: 10px; position: relative; }
.details {
  border: 0; background: none; padding: 4px 2px; cursor: pointer; color: var(--muted);
  font: 500 13.5px/1.2 system-ui, sans-serif; text-decoration: underline; text-underline-offset: 3px;
  text-decoration-color: rgb(255 255 255 / 25%);
}
.details:hover { color: var(--fg); }
.menu {
  position: absolute; right: 0; bottom: calc(100% + 6px); min-width: 216px; padding: 6px;
  border-radius: 14px; background: ${POPUP_BASE.menu}; border: 1px solid rgb(255 255 255 / 14%);
  box-shadow: 0 16px 40px rgb(0 0 0 / 55%);
  transform-origin: var(--ox, 100%) var(--oy, 100%);
  animation: menu-in 180ms var(--ease) both;
}
.menu[hidden] { display: none; }
.menu.settled { animation: none; }
@keyframes menu-in { from { opacity: 0; transform: scale(0.9); } }
.menu button {
  display: block; width: 100%; text-align: left; border: 0; background: none; color: var(--fg);
  padding: 9px 10px; border-radius: 9px; font: 500 14px/1.2 system-ui, sans-serif; cursor: pointer;
}
.menu button:hover, .menu button:focus-visible { background: rgb(255 255 255 / 9%); }

/* Verdict « normal » : une seule ligne, fenêtre réduite. */
.pop.compact { width: auto; max-width: 360px; padding: 10px 10px 10px 14px; border-radius: 999px; }
.pop.compact .head { gap: 8px; }
.pop.compact .title { font-size: 15px; font-weight: 600; white-space: nowrap; }
.pop.compact .action { margin: 0; }
.pop.compact .foot { margin: 0; }
.pop.compact .menu { bottom: calc(100% + 14px); }
.row { display: flex; align-items: center; gap: 8px; }

.visually-hidden {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
button:focus-visible { outline: 2px solid ${POPUP_BASE.focus}; outline-offset: 2px; }
.pop:focus { outline: none; }

@media (prefers-reduced-motion: reduce) {
  .pop, .pop *, .pop *::before, .pop *::after { animation: none !important; transition: none !important; }
}
.pop.reduced, .pop.reduced *, .pop.reduced *::before, .pop.reduced *::after {
  animation: none !important; transition: none !important;
}
`;
