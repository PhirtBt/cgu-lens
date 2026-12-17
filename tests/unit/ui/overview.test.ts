import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Finding, LegalLink } from '../../../src/shared/types';
import {
  MAX_LINKED_DOCS,
  globalRisk,
  planSiteDocuments,
  topFindings,
} from '../../../src/ui/overview';

const PAGE = 'https://www.tf1.fr/';

function link(href: string, type: LegalLink['type'], score = 3, sameOrigin = true): LegalLink {
  return { href, text: href, type, score, context: 'footer', sameOrigin };
}

function finding(ruleId: string, severity: Finding['severity'], start: number): Finding {
  return {
    ruleId,
    severity,
    label: ruleId,
    explanation: '',
    quote: 'x',
    start,
    end: start + 1,
    origin: 'rules',
  };
}

function result(findings: Finding[], ok = true): AnalysisResult {
  return {
    ok,
    catalogVersion: '1.0.1',
    language: 'fr',
    findings,
    stats: {
      characters: 0,
      words: 0,
      readingMinutes: 0,
      points: { red: 0, orange: 0, green: 0 },
      passages: { red: 0, orange: 0, green: 0 },
      coverage: 1,
      analyzedCharacters: 0,
    },
    warnings: [],
  };
}

describe('documents du site à lire', () => {
  it('un document par type, même origine, dans l’ordre confidentialité, cookies, CGU', () => {
    const plan = planSiteDocuments(
      [
        link('https://www.tf1.fr/cgu', 'terms'),
        link('https://www.tf1.fr/politique-cookies', 'cookies'),
        link('https://www.tf1.fr/politique-protection-donnees', 'privacy', 4),
        link('https://www.tf1.fr/donnees-personnelles', 'privacy', 2),
        link('https://www.tf1.fr/mentions-legales', 'legal-notice'),
      ],
      PAGE,
      null,
    );
    expect(plan.read.map((l) => l.href)).toEqual([
      'https://www.tf1.fr/politique-protection-donnees',
      'https://www.tf1.fr/politique-cookies',
      'https://www.tf1.fr/cgu',
    ]);
    expect(plan.other.map((l) => l.href)).toEqual([
      'https://www.tf1.fr/donnees-personnelles',
      'https://www.tf1.fr/mentions-legales',
    ]);
  });

  it('ne lit jamais un autre site, ni la page elle-même, ni le type déjà affiché', () => {
    const plan = planSiteDocuments(
      [
        link('https://groupe-tf1.fr/cgu', 'terms', 5, false),
        link('https://www.tf1.fr/politique-protection-donnees#cookies', 'privacy'),
        link('https://www.tf1.fr/politique-cookies', 'cookies'),
      ],
      'https://www.tf1.fr/politique-protection-donnees',
      'privacy',
    );
    expect(plan.read.map((l) => l.href)).toEqual(['https://www.tf1.fr/politique-cookies']);
    expect(plan.other.map((l) => l.href)).toEqual(['https://groupe-tf1.fr/cgu']);
  });

  it('au plus trois documents lus', () => {
    const plan = planSiteDocuments(
      [
        link('https://www.tf1.fr/a', 'privacy'),
        link('https://www.tf1.fr/b', 'cookies'),
        link('https://www.tf1.fr/c', 'terms'),
        link('https://www.tf1.fr/d', 'sales'),
      ],
      PAGE,
      null,
    );
    expect(plan.read).toHaveLength(MAX_LINKED_DOCS);
    expect(plan.other.map((l) => l.href)).toEqual(['https://www.tf1.fr/d']);
  });
});

describe('risque global', () => {
  it('élevé dès deux points graves distincts, tous documents confondus', () => {
    const risk = globalRisk({
      results: [
        result([finding('a', 'red', 0), finding('a', 'red', 5)]),
        result([finding('b', 'red', 0), finding('c', 'green', 3)]),
      ],
      banners: [],
    });
    expect(risk).toMatchObject({ level: 'high', points: { red: 2, orange: 0, green: 1 } });
    expect(risk.documents).toBe(2);
  });

  it('moyen pour un bandeau à 50 partenaires sans point grave', () => {
    expect(
      globalRisk({ results: [], banners: [{ cookieWall: false, asymmetries: 0, partners: 50 }] })
        .level,
    ).toBe('medium');
  });

  it('élevé pour un mur de cookies, faible si rien à signaler, inconnu si rien lu', () => {
    expect(globalRisk({ results: [], banners: [{ cookieWall: true, asymmetries: 0 }] }).level).toBe(
      'high',
    );
    expect(globalRisk({ results: [result([])], banners: [] }).level).toBe('low');
    expect(globalRisk({ results: [result([], false)], banners: [] }).level).toBe('unknown');
  });
});

describe('points les plus graves d’un document', () => {
  it('une entrée par règle, graves d’abord, jamais de point favorable', () => {
    const top = topFindings(
      [
        finding('watch', 'orange', 1),
        finding('good', 'green', 2),
        finding('bad', 'red', 9),
        finding('bad', 'red', 12),
        finding('worse', 'red', 4),
      ],
      3,
    );
    expect(top.map((f) => f.ruleId)).toEqual(['worse', 'bad', 'watch']);
  });
});
