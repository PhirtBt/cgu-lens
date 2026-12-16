/**
 * Build de l'extension dans dist/ (chargeable via chrome://extensions, « Charger l'extension non
 * empaquetée »). Tout le code est empaqueté localement : aucun script distant, aucun eval.
 *
 * Usage : node scripts/build.mjs
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { COOKIE_DB_CACHE, COOKIE_DB_COMMIT, COOKIE_DB_REPOSITORY } from './cookie-db.mjs';
import { ICON_SIZES, iconPng } from './icons.mjs';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// 1. Base de cookies ouverte (téléchargée une fois, vérifiée par empreinte, en cache).
const data = spawnSync(process.execPath, [join(ROOT, 'scripts', 'cookie-db.mjs')], {
  stdio: 'inherit',
});
if (data.status !== 0) process.exit(data.status ?? 1);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 2. Code : un fichier par contexte d'exécution.
const common = {
  bundle: true,
  target: ['chrome116'],
  minify: false,
  sourcemap: false,
  legalComments: 'eof',
  logLevel: 'warning',
  charset: 'utf8',
};
await build({
  ...common,
  entryPoints: {
    background: 'src/background/background.ts',
    panel: 'src/ui/panel.ts',
    dashboard: 'src/ui/dashboard.ts',
  },
  format: 'esm',
  outdir: DIST,
});
await build({
  ...common,
  entryPoints: {
    content: 'src/content/content.ts',
    'content-auto': 'src/content/auto.ts',
    'analysis-worker': 'src/ui/analysis-worker.ts',
  },
  format: 'iife',
  outdir: DIST,
});

// 3. Fichiers statiques.
cpSync(
  join(ROOT, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'),
  join(DIST, 'pdf.worker.min.mjs'),
);
for (const file of ['panel.html', 'dashboard.html', 'ui.css']) {
  cpSync(join(ROOT, 'src', 'ui', file), join(DIST, file));
}
cpSync(join(ROOT, 'src', '_locales'), join(DIST, '_locales'), { recursive: true });
mkdirSync(join(DIST, 'icons'));
for (const size of ICON_SIZES)
  writeFileSync(join(DIST, 'icons', `icon-${size}.png`), iconPng(size));

const manifest = JSON.parse(readFileSync(join(ROOT, 'src', 'manifest.json'), 'utf8'));
manifest.version = pkg.version;
writeFileSync(join(DIST, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// 4. Licences : la nôtre et celles des composants tiers (Apache-2.0, § 4).
mkdirSync(join(DIST, 'licenses'));
cpSync(join(ROOT, 'LICENSE'), join(DIST, 'LICENSE'));
cpSync(
  join(ROOT, 'node_modules', 'pdfjs-dist', 'LICENSE'),
  join(DIST, 'licenses', 'pdfjs-dist-LICENSE.txt'),
);
const cookieLicense = join(COOKIE_DB_CACHE, 'LICENSE');
if (!existsSync(cookieLicense)) throw new Error('Licence de la base de cookies absente du cache');
cpSync(cookieLicense, join(DIST, 'licenses', 'open-cookie-database-LICENSE.txt'));
writeFileSync(
  join(DIST, 'licenses', 'open-cookie-database-NOTICE.txt'),
  [
    'Open Cookie Database',
    `Source : ${COOKIE_DB_REPOSITORY} (commit ${COOKIE_DB_COMMIT})`,
    'Licence : Apache License 2.0 (texte complet : open-cookie-database-LICENSE.txt)',
    '',
    'Modifications apportées par CGU Lens : seuls le nom de chaque cookie, sa catégorie et',
    "l'indicateur de motif (joker) sont conservés, sous forme d'index nom → catégorie intégré au",
    "code de l'extension. Les catégories sont regroupées : Functional, Necessary et Security →",
    'essentiel ; Personalization → préférences ; Analytics → mesure ; Marketing → publicité.',
    '',
  ].join('\n'),
);
writeFileSync(
  join(DIST, 'licenses', 'pdfjs-dist-NOTICE.txt'),
  `pdf.js (pdfjs-dist ${pkg.dependencies['pdfjs-dist']}), Mozilla Foundation, Apache License 2.0 (texte complet : pdfjs-dist-LICENSE.txt). Fichiers utilisés sans modification : build/pdf.mjs (intégré à panel.js) et build/pdf.worker.min.mjs.\n`,
);

// 5. Contrôles : aucun eval, aucun script chargé depuis le réseau.
const forbidden = [
  /\beval\(/,
  /\bnew Function\(/,
  /\bimportScripts\(/,
  /<script[^>]+src=["']https?:/i,
];
const problems = [];
let total = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path);
      continue;
    }
    total += statSync(path).size;
    if (!/\.(m?js|html)$/.test(name)) continue;
    const text = readFileSync(path, 'utf8');
    for (const pattern of forbidden) {
      if (pattern.test(text)) problems.push(`${path.slice(DIST.length + 1)} : ${pattern}`);
    }
  }
}
walk(DIST);
if (problems.length > 0) {
  console.error(`Build refusé :\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(
  `Extension construite dans dist/ (${(total / 1024).toFixed(0)} Kio, version ${pkg.version}).`,
);
