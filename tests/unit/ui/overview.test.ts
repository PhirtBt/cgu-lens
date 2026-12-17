import { describe, expect, it } from 'vitest';
import type { Finding, LegalLink } from '../../../src/shared/types';
import { MAX_LINKED_DOCS, planSiteDocuments, topFindings } from '../../../src/ui/overview';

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
