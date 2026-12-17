import { describe, expect, it } from 'vitest';
import {
  MAX_PASSAGES_PER_RULE,
  analyzeDocument,
  analyzeExcerpt,
  isNegated,
} from '../../../src/analyzer/analyze';
import { buildDocument } from '../../../src/analyzer/text';
import type { Finding, SourceDocument } from '../../../src/shared/types';
import { loadLabeled } from './evaluation';
import { blocksFromText, loadRuleCases, loadTextFixtures } from './fixtures';

// Les phrases construites ci-dessous servent uniquement à tester le moteur (négation, découpage) ;
// la pertinence des règles est mesurée sur des textes réels (rules.test.ts, evaluation.test.ts).

function doc(text: string): SourceDocument {
  return buildDocument(blocksFromText(text), {
    url: 'https://example.invalid/',
    title: 'Test',
    kind: 'text',
  });
}

function ids(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map((finding) => finding.ruleId))].sort();
}

const FR_FILLER =
  'Les présentes conditions générales décrivent les règles applicables au service et les droits des utilisateurs. ' +
  'Elles sont rédigées en français et peuvent être consultées à tout moment depuis la page d’accueil du site. ';

describe('négation et contexte', () => {
  it('« We do not sell your personal information » donne un point vert, pas rouge', () => {
    const findings = analyzeExcerpt('We do not sell your personal information.', 'en');
    expect(ids(findings)).toEqual(['no-data-sale']);
  });

  it('« Nous ne vendons pas vos données personnelles » donne un point vert', () => {
    expect(ids(analyzeExcerpt('Nous ne vendons pas vos données personnelles.', 'fr'))).toEqual([
      'no-data-sale',
    ]);
  });

  it('une exception (« sauf ») rétablit le point rouge et supprime le vert', () => {
    const findings = analyzeExcerpt(
      'Nous ne vendons pas vos données personnelles, sauf à nos annonceurs.',
      'fr',
    );
    expect(ids(findings)).toEqual(['data-sale-sharing']);
  });

  it('« ne … que » est une restriction, pas une négation', () => {
    const findings = analyzeExcerpt(
      'Nous ne partageons vos données qu’avec nos partenaires commerciaux.',
      'fr',
    );
    expect(ids(findings)).toEqual(['partner-sharing']);
  });

  it('une négation dans une autre proposition ne compte pas', () => {
    const findings = analyzeExcerpt(
      'We do not read your messages; however, we share your personal data with advertisers for their own marketing purposes.',
      'en',
    );
    expect(ids(findings)).toContain('data-sale-sharing');
    expect(ids(findings)).not.toContain('no-data-sale');
  });

  it('les règles « insensibles » restent actives malgré la négation', () => {
    expect(ids(analyzeExcerpt('Class actions are not permitted under these Terms.', 'en'))).toEqual(
      ['class-action-waiver'],
    );
    expect(
      ids(
        analyzeExcerpt('La société ne saurait être tenue responsable des pertes de données.', 'fr'),
      ),
    ).toEqual(['liability-limitation']);
  });

  it('isNegated limite la recherche à la proposition de l’ancre', () => {
    const sentence = 'Nous ne lisons pas vos messages, mais nous vendons vos données.';
    const index = sentence.indexOf('vendons');
    expect(isNegated(sentence, { index, length: 7 }, 'fr')).toBe(false);
    const negated = 'Nous ne vendons jamais vos données.';
    expect(isNegated(negated, { index: negated.indexOf('vendons'), length: 7 }, 'fr')).toBe(true);
  });

  it('un préavis annoncé dans la phrase suivante neutralise « modification à tout moment »', () => {
    const result = analyzeDocument(
      doc(
        'We may change these terms at any time. We will notify you at least 30 days before the changes take effect. ' +
          'These terms govern your use of the service and explain your rights and our obligations in plain language. ' +
          'Please read them carefully before you create an account or use the service in any way.',
      ),
      { language: 'en' },
    );
    expect(result.ok).toBe(true);
    expect(ids(result.findings)).toEqual(['notice-before-change']);
  });

  it('phrase coupée en lignes : le préavis promis plus loin annule le point, la citation reste dans une ligne', () => {
    // CU de Doctolib archivées par Open Terms Archive (une ligne par paragraphe Markdown).
    const lines = [
      'Doctolib est libre de modifier les présentes CU à tout moment,',
      'notamment afin de prendre en compte toute modification du Site,',
      'de la Plateforme Doctolib et/ou de ses Services ainsi que toute',
      'évolution ou contrainte légale, réglementaire, jurisprudentielle',
      'et/ou technique. En cas de modification(s) significative(s)',
      'apportée(s) au Site, à la Plateforme Doctolib, aux Services et/ou à',
      'leurs conditions et modalités d’accès et d’utilisation, Doctolib en',
      'informera l’Utilisateur par tout moyen et moyennant un préavis',
      'raisonnable.',
    ];
    const source = buildDocument(
      [...blocksFromText(FR_FILLER.repeat(3)), ...lines.map((text) => ({ text }))],
      { url: 'https://example.invalid/cu', title: 'CU', kind: 'text' },
    );
    const result = analyzeDocument(source, { language: 'fr' });
    expect(ids(result.findings)).toEqual(['notice-before-change']);
    for (const finding of result.findings) {
      expect(lines.some((line) => line.includes(finding.quote))).toBe(true);
    }
  });

  it('un titre n’est pas une clause : « AI Features, Training, and Your Data » ne relève rien', () => {
    const source = buildDocument(
      [
        ...blocksFromText(
          'These terms govern your use of the service and explain your rights and our obligations in plain language. '.repeat(
            3,
          ),
        ),
        { text: 'J. AI Features, Training, and Your Data', isHeading: true },
        { text: 'We do not use Your Content to train AI models without your permission.' },
      ],
      { url: 'https://example.invalid/terms', title: 'Terms', kind: 'text' },
    );
    expect(ids(analyzeDocument(source, { language: 'en' }).findings)).toEqual(['no-ai-training']);
  });

  it('une entrée de sommaire qui répète un titre n’est pas une clause (CGU GitHub, 17/12/2026)', () => {
    // github/site-policy (CC0), Policies/github-terms/github-terms-of-service.md : cellule du
    // tableau récapitulatif (l. 32), titre (l. 237) et clause (l. 252), tels que github.com les
    // affiche (une cellule de tableau = un bloc).
    const clause =
      'You also grant GitHub and its Affiliates a license to collect and use your Inputs and Outputs to develop, train and improve artificial intelligence and machine learning models and technologies including those that power AI Features, unless (a) you opt out through your account settings, or (b) your use of the Service is governed by a GitHub Customer Agreement or volume licensing agreement.';
    const source = buildDocument(
      [
        ...blocksFromText(
          'These terms govern your use of the service and explain your rights and our obligations in plain language. '.repeat(
            3,
          ),
        ),
        { text: 'J. AI Features, Training, and Your Data' },
        { text: 'J. AI Features, Training, and Your Data', isHeading: true },
        { text: clause },
      ],
      { url: 'https://github.com/github/site-policy', title: 'Terms', kind: 'html' },
    );
    const findings = analyzeDocument(source, { language: 'en' }).findings;
    const training = findings.filter((f) => f.ruleId === 'ai-training');
    expect(training.length).toBeGreaterThan(0);
    for (const finding of training) {
      expect(clause).toContain(finding.quote);
      expect(finding.quote).not.toBe('J. AI Features, Training, and Your Data');
    }
  });

  it('une licence sur vos suggestions (« Feedback ») n’est pas une licence sur vos contenus', () => {
    // github/site-policy (CC0), github-terms-of-service.md, K.3 Feedback (Beta Previews).
    const feedback =
      'If you choose to give us any ideas, know-how, algorithms, code contributions, suggestions, enhancement requests, recommendations or any other feedback for our products or services (collectively, “Feedback”), you acknowledge and agree that GitHub will have a royalty-free, fully paid-up, worldwide, transferable, sub-licensable, irrevocable and perpetual license to implement, use, modify, commercially exploit and/or incorporate the Feedback into our products, services, and documentation.';
    expect(ids(analyzeExcerpt(feedback, 'en'))).not.toContain('content-license-broad');
    // Chaque marque suffit seule : terme défini, ou licence dont l'objet est « the Feedback ».
    expect(
      ids(analyzeExcerpt(feedback.replace(' (collectively, “Feedback”)', ''), 'en')),
    ).not.toContain('content-license-broad');
    expect(
      ids(analyzeExcerpt(feedback.replace('incorporate the Feedback', 'incorporate it'), 'en')),
    ).not.toContain('content-license-broad');
    // Une licence sur vos contenus qui mentionne vos retours reste relevée.
    expect(
      ids(
        analyzeExcerpt(
          'You grant us a worldwide, perpetual and irrevocable license to use Your Content, and we welcome your feedback.',
          'en',
        ),
      ),
    ).toContain('content-license-broad');
  });

  it('un bloc court qui ne répète aucun titre reste lu comme une clause', () => {
    const source = buildDocument(
      [
        ...blocksFromText(
          'These terms govern your use of the service and explain your rights and our obligations in plain language. '.repeat(
            3,
          ),
        ),
        { text: 'Changes', isHeading: true },
        { text: 'We may change these terms at any time without notice' },
      ],
      { url: 'https://example.invalid/terms', title: 'Terms', kind: 'html' },
    );
    expect(ids(analyzeDocument(source, { language: 'en' }).findings)).toContain(
      'unilateral-change',
    );
  });

  it('une interdiction faite à l’utilisateur ne décrit pas une pratique du service', () => {
    const findings = analyzeExcerpt(
      'You may not use the API to download data for the purposes of selling users’ personal information.',
      'en',
    );
    expect(ids(findings)).toEqual([]);
  });

  it('un point vert n’est jamais déduit de l’absence de clause', () => {
    const result = analyzeDocument(doc(FR_FILLER.repeat(4)), { language: 'fr' });
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
    expect(result.stats.points).toEqual({ red: 0, orange: 0, green: 0 });
  });
});

describe('citations exactes (garantie « aucune invention »)', () => {
  function checkFindings(document: SourceDocument, findings: readonly Finding[]): void {
    for (const finding of findings) {
      expect(finding.quote.length).toBeGreaterThan(0);
      expect(document.text.slice(finding.start, finding.end)).toBe(finding.quote);
      expect(document.text.includes(finding.quote)).toBe(true);
      expect(finding.origin).toBe('rules');
    }
  }

  it('sur les documents réels complets, chaque citation est une sous-chaîne exacte', () => {
    let total = 0;
    for (const fixture of loadTextFixtures()) {
      const result = analyzeDocument(fixture.doc);
      expect(result.ok, fixture.name).toBe(true);
      checkFindings(fixture.doc, result.findings);
      for (const finding of result.findings) {
        // Les paragraphes des fixtures tiennent sur une ligne : la citation existe aussi dans le
        // fichier brut, octet pour octet.
        expect(fixture.raw.includes(finding.quote), `${fixture.name}: ${finding.quote}`).toBe(true);
      }
      total += result.findings.length;
    }
    expect(total).toBeGreaterThan(20);
  });

  it('sur toutes les phrases étiquetées, chaque citation est une sous-chaîne exacte', () => {
    const items = [...loadLabeled('dev'), ...loadLabeled('test'), ...loadRuleCases()];
    for (const item of items) {
      for (const finding of analyzeExcerpt(item.text, item.lang)) {
        expect(item.text.includes(finding.quote), item.id).toBe(true);
      }
    }
  });

  it('une phrase très longue est citée par extrait, toujours exact', () => {
    const long =
      'In addition to the other provisions described in this section and in the sections that follow, which you should read carefully because they explain many details about the service, ' +
      'we may share your personal data with advertisers for their own marketing purposes, ' +
      'and these advertisers may combine it with other information that they hold about you from many other sources over a long period of time and in many different countries around the world.';
    const document = doc(`${long} ${FR_FILLER}`);
    const result = analyzeDocument(document, { language: 'en' });
    const finding = result.findings.find((f) => f.ruleId === 'data-sale-sharing');
    expect(finding).toBeDefined();
    if (!finding) return;
    expect(finding.quote.length).toBeLessThan(long.length);
    expect(finding.quote).toContain('advertisers for their own marketing purposes');
    expect(document.text.slice(finding.start, finding.end)).toBe(finding.quote);
    expect(finding.quote).toBe(finding.quote.trim());
  });
});

describe('textes illisibles, langue et longueur', () => {
  it('texte illisible : aucune synthèse', () => {
    const garbage = '%$#@ 0x1f 0x2e ### ||| ... ;;; '.repeat(20);
    const result = analyzeDocument(doc(garbage));
    expect(result.ok).toBe(false);
    expect(result.error).toBe('unreadable-text');
    expect(result.findings).toEqual([]);
  });

  it('texte mal décodé (mojibake) : aucune synthèse', () => {
    const mojibake =
      'Les donnÃ©es personnelles sont conservÃ©es et vendues Ã nos partenaires. '.repeat(10);
    const result = analyzeDocument(doc(mojibake));
    expect(result.ok).toBe(false);
    expect(result.error).toBe('unreadable-text');
    expect(result.findings).toEqual([]);
  });

  it('texte trop court : aucune synthèse', () => {
    const result = analyzeDocument(doc('Nous vendons vos données personnelles.'));
    expect(result.ok).toBe(false);
    expect(result.findings).toEqual([]);
  });

  it('langue non prise en charge : aucun point, erreur explicite', () => {
    const german =
      'Wir verkaufen Ihre personenbezogenen Daten nicht. Diese Bedingungen gelten für die Nutzung des Dienstes und werden regelmäßig aktualisiert. ' +
      'Bitte lesen Sie die folgenden Abschnitte sorgfältig durch, bevor Sie ein Konto erstellen und den Dienst verwenden. ';
    const result = analyzeDocument(doc(german.repeat(3)));
    expect(result.ok).toBe(false);
    expect(result.language).toBe('other');
    expect(result.error).toBe('unsupported-language');
    expect(result.findings).toEqual([]);
  });

  it('document trop long : analyse partielle signalée, couverture exacte', () => {
    const fixture = loadTextFixtures().find((f) => f.name === 'en-github-terms.txt');
    expect(fixture).toBeDefined();
    if (!fixture) return;
    const partial = buildDocument(blocksFromText(fixture.raw), {
      url: fixture.doc.url,
      title: fixture.doc.title,
      kind: 'text',
      maxChars: 20_000,
    });
    expect(partial.truncated).toBe(true);
    expect(partial.text.length).toBeLessThanOrEqual(20_000);
    const result = analyzeDocument(partial);
    expect(result.ok).toBe(true);
    expect(result.warnings).toContain('too-long');
    expect(result.stats.coverage).toBeGreaterThan(0);
    expect(result.stats.coverage).toBeLessThan(1);
    expect(result.stats.analyzedCharacters).toBe(partial.text.length);
    expect(result.stats.characters).toBe(fixture.doc.originalLength);
    for (const finding of result.findings)
      expect(finding.end).toBeLessThanOrEqual(partial.text.length);
  });
});

describe('statistiques et limites', () => {
  it('compte les points distincts et les passages par gravité', () => {
    const fixture = loadTextFixtures().find((f) => f.name === 'en-github-terms.txt');
    if (!fixture) throw new Error('fixture manquante');
    const result = analyzeDocument(fixture.doc);
    const red = new Set(result.findings.filter((f) => f.severity === 'red').map((f) => f.ruleId));
    expect(result.stats.points.red).toBe(red.size);
    expect(result.stats.passages.red).toBe(
      result.findings.filter((f) => f.severity === 'red').length,
    );
    expect(result.stats.words).toBeGreaterThan(5000);
    expect(result.stats.readingMinutes).toBe(Math.ceil(result.stats.words / 200));
    expect(result.stats.coverage).toBe(1);
  });

  it(`garde au plus ${String(MAX_PASSAGES_PER_RULE)} passages par règle mais compte tout`, () => {
    const sentence =
      'We may share your personal data with advertisers for their own marketing purposes. ';
    const result = analyzeDocument(doc(sentence.repeat(30)), { language: 'en' });
    const kept = result.findings.filter((f) => f.ruleId === 'data-sale-sharing');
    expect(kept.length).toBe(MAX_PASSAGES_PER_RULE);
    expect(result.stats.passages.red).toBe(30);
    expect(result.stats.points.red).toBe(1);
  });

  it('signale la progression jusqu’au bout', () => {
    const calls: [number, number][] = [];
    const fixture = loadTextFixtures().find((f) => f.name === 'fr-club1-cgu.txt');
    if (!fixture) throw new Error('fixture manquante');
    analyzeDocument(fixture.doc, { onProgress: (done, total) => calls.push([done, total]) });
    expect(calls.length).toBeGreaterThan(0);
    const last = calls[calls.length - 1];
    expect(last?.[0]).toBe(last?.[1]);
  });

  it('ne lève jamais d’exception, même sur des entrées arbitraires', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const alphabet = 'abcdéèàçùAZ ,.;:!?«»’\'"()-\n0123456789ß漢字';
    for (let i = 0; i < 200; i++) {
      let text = '';
      const length = Math.floor(random() * 600);
      for (let j = 0; j < length; j++)
        text += alphabet.charAt(Math.floor(random() * alphabet.length));
      expect(() => analyzeDocument(doc(text))).not.toThrow();
      expect(() => analyzeExcerpt(text, random() < 0.5 ? 'fr' : 'en')).not.toThrow();
    }
  });
});
