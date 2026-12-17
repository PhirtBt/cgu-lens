/**
 * Vue d'ensemble d'un site : quels documents liés lire et points les plus graves de chaque
 * document (le niveau global est le verdict, voir src/verdict). Fonctions pures.
 */
import type { Finding, LegalDocType, LegalLink, Severity } from '../shared/types';

/** Documents lus d'emblée, dans cet ordre. Les mentions légales ne sont que proposées. */
export const SITE_DOC_TYPES: readonly LegalDocType[] = ['privacy', 'cookies', 'terms', 'sales'];

/** Nombre maximal de documents liés lus pour une page (une requête chacun, vers le site). */
export const MAX_LINKED_DOCS = 3;

function withoutHash(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.href;
  } catch {
    return url;
  }
}

export interface SitePlan {
  /** Liens lus d'emblée : même origine que la page, un par type de document. */
  read: LegalLink[];
  /** Autres liens juridiques, proposés à l'ouverture (autre site, type en double, au-delà du maximum). */
  other: LegalLink[];
}

/**
 * Choisit les documents liés à lire : un par type (le lien le mieux noté), sur la même origine
 * que la page, sans relire le document affiché ni un type déjà couvert par la page.
 */
export function planSiteDocuments(
  links: readonly LegalLink[],
  pageUrl: string,
  pageType: LegalDocType | null,
  max = MAX_LINKED_DOCS,
): SitePlan {
  const page = withoutHash(pageUrl);
  const read: LegalLink[] = [];
  const used = new Set<string>();
  for (const type of SITE_DOC_TYPES) {
    if (type === pageType || read.length >= max) continue;
    const best = links
      .filter((link) => link.type === type && link.sameOrigin && withoutHash(link.href) !== page)
      .sort((a, b) => b.score - a.score)[0];
    if (best && !used.has(withoutHash(best.href))) {
      read.push(best);
      used.add(withoutHash(best.href));
    }
  }
  const other = links.filter(
    (link) => !used.has(withoutHash(link.href)) && withoutHash(link.href) !== page,
  );
  return { read, other };
}

const SEVERITY_RANK: Record<Severity, number> = { red: 0, orange: 1, green: 2 };

/**
 * Points les plus graves d'un document : une entrée par règle (son premier passage), les graves
 * d'abord, puis ceux à surveiller. Les points favorables ne sont jamais des « points graves ».
 */
export function topFindings(findings: readonly Finding[], count = 2): Finding[] {
  const firstByRule = new Map<string, Finding>();
  for (const finding of findings) {
    if (finding.severity === 'green' || firstByRule.has(finding.ruleId)) continue;
    firstByRule.set(finding.ruleId, finding);
  }
  return [...firstByRule.values()]
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.start - b.start)
    .slice(0, count);
}
