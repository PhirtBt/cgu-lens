/**
 * Catégorie d'un cookie d'après son nom, selon l'Open Cookie Database (Apache-2.0), préparée
 * par scripts/cookie-db.mjs. Un nom absent de la base reste « inconnu » : rien n'est deviné.
 */
import cookieDb from './cookie-db.generated.json';
import { cookieIntrusiveness, type CookieCategory } from './grid';
import { normalizeSite, type Observation } from './registry';

export type CookieReliability = 'exact' | 'pattern' | 'unknown';

export interface CookieClass {
  category: CookieCategory;
  reliability: CookieReliability;
}

type Code = 'e' | 'p' | 'a' | 'm';

const CATEGORY_OF_CODE: Record<Code, CookieCategory> = {
  e: 'essential',
  p: 'preferences',
  a: 'analytics',
  m: 'advertising',
};

function isCode(value: unknown): value is Code {
  return value === 'e' || value === 'p' || value === 'a' || value === 'm';
}

const EXACT = new Map<string, Code>();
for (const [name, code] of Object.entries(cookieDb.exact)) {
  if (isCode(code)) EXACT.set(name, code);
}
const PREFIXES: [string, Code][] = [];
for (const pair of cookieDb.prefixes) {
  const [prefix, code] = pair;
  if (typeof prefix === 'string' && isCode(code)) PREFIXES.push([prefix, code]);
}

export const COOKIE_DB_INFO = {
  source: cookieDb.source,
  commit: cookieDb.commit,
  license: cookieDb.license,
  names: EXACT.size,
  patterns: PREFIXES.length,
} as const;

export function classifyCookie(name: string): CookieClass {
  const exact = EXACT.get(name);
  if (exact) return { category: CATEGORY_OF_CODE[exact], reliability: 'exact' };
  for (const [prefix, code] of PREFIXES) {
    if (name.startsWith(prefix) && name.length > prefix.length) {
      return { category: CATEGORY_OF_CODE[code], reliability: 'pattern' };
    }
  }
  return { category: 'unknown', reliability: 'unknown' };
}

export interface CookieLike {
  name: string;
  domain: string;
}

const MAX_NAMES = 20;

/** Regroupe les cookies par site et par catégorie : une entrée du registre par groupe. */
export function cookieObservations(cookies: readonly CookieLike[], at: string): Observation[] {
  const groups = new Map<
    string,
    { site: string; category: CookieCategory; names: Set<string>; reliability: CookieReliability }
  >();
  for (const cookie of cookies) {
    const site = normalizeSite(cookie.domain);
    if (site === null) continue;
    const { category, reliability } = classifyCookie(cookie.name);
    const key = `${site}|${category}`;
    let group = groups.get(key);
    if (!group) {
      group = { site, category, names: new Set(), reliability };
      groups.set(key, group);
    }
    group.names.add(cookie.name);
    // La fiabilité d'un groupe est celle de son cookie le moins bien identifié.
    if (reliability === 'pattern' && group.reliability === 'exact') group.reliability = 'pattern';
  }
  return [...groups.values()].map((group) => {
    const names = [...group.names].sort();
    return {
      type: 'cookies' as const,
      site: group.site,
      key: group.category,
      label: names.slice(0, 5).join(', '),
      confidence: 'certain' as const,
      intrusiveness: cookieIntrusiveness(group.category),
      details: {
        count: names.length,
        names: names.slice(0, MAX_NAMES),
        reliability: group.reliability,
      },
      at,
    };
  });
}
