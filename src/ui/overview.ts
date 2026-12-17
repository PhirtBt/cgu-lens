/**
 * Vue d'ensemble d'un site : quels documents liés lire, niveau de risque global et points les
 * plus graves de chaque document. Fonctions pures, testées sans navigateur.
 */
import type { AnalysisResult, Finding, LegalDocType, LegalLink, Severity } from '../shared/types';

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

export type RiskLevel = 'high' | 'medium' | 'low' | 'unknown';

export interface RiskInput {
  results: readonly AnalysisResult[];
  /** Bandeaux de consentement de la page. */
  banners: readonly { cookieWall: boolean; asymmetries: number; partners?: number }[];
}

export interface RiskSummary {
  level: RiskLevel;
  /** Points distincts (règles) par gravité, tous documents confondus. */
  points: Record<Severity, number>;
  /** Documents analysés avec succès. */
  documents: number;
  cookieWall: boolean;
  asymmetries: number;
  partners: number;
}

/** Nombre de sociétés tierces à partir duquel un bandeau compte comme un point à surveiller. */
export const MANY_PARTNERS = 10;

/**
 * Niveau de risque global, volontairement simple et explicable :
 * - élevé : au moins deux points graves, ou un mur de cookies ;
 * - moyen : un point grave, un point à surveiller, un bandeau trompeur ou beaucoup de tiers ;
 * - faible : des documents ou un bandeau lus, sans rien de tout cela ;
 * - inconnu : rien n'a pu être lu.
 */
export function globalRisk(input: RiskInput): RiskSummary {
  const points: Record<Severity, number> = { red: 0, orange: 0, green: 0 };
  let documents = 0;
  for (const result of input.results) {
    if (!result.ok) continue;
    documents++;
    for (const severity of ['red', 'orange', 'green'] as const) {
      points[severity] += new Set(
        result.findings.filter((f) => f.severity === severity).map((f) => f.ruleId),
      ).size;
    }
  }
  const cookieWall = input.banners.some((banner) => banner.cookieWall);
  const asymmetries = input.banners.reduce((sum, banner) => sum + banner.asymmetries, 0);
  const partners = Math.max(0, ...input.banners.map((banner) => banner.partners ?? 0));
  let level: RiskLevel;
  if (points.red >= 2 || cookieWall) level = 'high';
  else if (points.red === 1 || points.orange > 0 || asymmetries > 0 || partners >= MANY_PARTNERS)
    level = 'medium';
  else if (documents > 0 || input.banners.length > 0) level = 'low';
  else level = 'unknown';
  return { level, points, documents, cookieWall, asymmetries, partners };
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
