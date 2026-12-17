/**
 * Prépare la base de cookies ouverte utilisée par le registre des autorisations :
 * Open Cookie Database (https://github.com/jkwakman/Open-Cookie-Database), licence Apache-2.0.
 *
 * Les données tierces ne sont pas versionnées dans ce dépôt : elles sont téléchargées depuis un
 * commit épinglé, vérifiées par empreinte SHA-256 et gardées en cache dans `.cache/`. Le fichier
 * dérivé `src/registry/cookie-db.generated.json` ne garde que le nom, la catégorie et l'indicateur
 * de motif de chaque cookie. Le build copie la licence de la base dans l'extension.
 *
 * Usage : node scripts/cookie-db.mjs
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COOKIE_DB_COMMIT = 'f4c74cb948703ec7392f541c75812b6ed97a3512';
export const COOKIE_DB_REPOSITORY = 'https://github.com/jkwakman/Open-Cookie-Database';
const BASE_URL = `https://raw.githubusercontent.com/jkwakman/Open-Cookie-Database/${COOKIE_DB_COMMIT}/`;
const FILES = {
  'open-cookie-database.csv': '851651208196dc2af44e49067d2744e0c7e63909e73d019ea68ea03a6265d8f3',
  LICENSE: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
};
const ROOT = join(import.meta.dirname, '..');
export const COOKIE_DB_CACHE = join(ROOT, '.cache', 'open-cookie-database', COOKIE_DB_COMMIT);
const OUTPUT = join(ROOT, 'src', 'registry', 'cookie-db.generated.json');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function cachedFile(name) {
  const path = join(COOKIE_DB_CACHE, name);
  return existsSync(path) && sha256(readFileSync(path)) === FILES[name] ? path : null;
}

async function download(name) {
  const response = await fetch(BASE_URL + name);
  if (!response.ok) throw new Error(`${name} : HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = sha256(bytes);
  if (digest !== FILES[name]) {
    throw new Error(`${name} : empreinte inattendue ${digest} (attendue ${FILES[name]})`);
  }
  mkdirSync(COOKIE_DB_CACHE, { recursive: true });
  writeFileSync(join(COOKIE_DB_CACHE, name), bytes);
}

/** Lecteur CSV (RFC 4180) : guillemets, virgules et sauts de ligne entre guillemets. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// Catégories de la base (README) : Functional = « technical, essential or strictly necessary ».
const CATEGORY_CODES = {
  Functional: 'e',
  Necessary: 'e',
  Security: 'e',
  Personalization: 'p',
  Analytics: 'a',
  Marketing: 'm',
};
const RANK = { e: 0, p: 1, a: 2, m: 3 };
/** Un motif trop court (« SR », « tp ») reconnaîtrait des cookies sans rapport. */
const MIN_PREFIX_LENGTH = 4;

export function buildCookieDb(csvText) {
  const [header, ...rows] = parseCsv(csvText);
  const col = (name) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`colonne absente : ${name}`);
    return index;
  };
  const nameCol = col('Cookie / Data Key name');
  const categoryCol = col('Category');
  const wildcardCol = col('Wildcard match');
  const exact = new Map();
  const prefixes = new Map();
  const keep = (map, name, code) => {
    const known = map.get(name);
    // Un même nom classé deux fois : la catégorie la plus intrusive l'emporte.
    if (known === undefined || RANK[code] > RANK[known]) map.set(name, code);
  };
  for (const row of rows) {
    let name = (row[nameCol] ?? '').trim();
    const code = CATEGORY_CODES[(row[categoryCol] ?? '').trim()];
    if (!name || !code || /%[A-Z]+%/.test(name)) continue;
    let wildcard = (row[wildcardCol] ?? '').trim() === '1';
    if (name.endsWith('*')) {
      name = name.replace(/\*+$/, '');
      wildcard = true;
    }
    if (wildcard) {
      if (name.length >= MIN_PREFIX_LENGTH) keep(prefixes, name, code);
    } else {
      keep(exact, name, code);
    }
  }
  const byName = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    source: COOKIE_DB_REPOSITORY,
    commit: COOKIE_DB_COMMIT,
    license: 'Apache-2.0',
    csvSha256: FILES['open-cookie-database.csv'],
    categories: { e: 'essential', p: 'preferences', a: 'analytics', m: 'advertising' },
    exact: Object.fromEntries([...exact.entries()].sort(byName)),
    // Les motifs les plus longs d'abord : le plus précis l'emporte.
    prefixes: [...prefixes.entries()].sort((a, b) => b[0].length - a[0].length || byName(a, b)),
  };
}

async function main() {
  const missing = Object.keys(FILES).filter((name) => cachedFile(name) === null);
  if (missing.length > 0 && process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY !== '1') {
    // fetch() de Node ne lit HTTPS_PROXY qu'avec NODE_USE_ENV_PROXY=1 (Node 22.21 et plus).
    const child = spawnSync(process.execPath, [import.meta.filename], {
      stdio: 'inherit',
      env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
    });
    process.exit(child.status ?? 1);
  }
  for (const name of missing) await download(name);
  const csvPath = cachedFile('open-cookie-database.csv');
  if (!csvPath) throw new Error('base de cookies introuvable après téléchargement');
  const db = buildCookieDb(readFileSync(csvPath, 'utf8'));
  writeFileSync(OUTPUT, `${JSON.stringify(db)}\n`);
  console.log(
    `Base de cookies : ${Object.keys(db.exact).length} noms, ${db.prefixes.length} motifs (commit ${COOKIE_DB_COMMIT.slice(0, 7)})`,
  );
}

/** Lancé directement (et non importé par build.mjs) ; chemins réels, pour Windows et les liens. */
function invokedDirectly() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(import.meta.filename);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main().catch((error) => {
    console.error(`Impossible de préparer la base de cookies : ${error.message}`);
    process.exit(1);
  });
}
