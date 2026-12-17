import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import {
  bannerDocument,
  categoriesIn,
  explainCategories,
  type CategoryReport,
  type CookieCategoryId,
} from '../../../src/consent/categories';
import { buildDocument } from '../../../src/analyzer/text';

const SITE = join(import.meta.dirname, '..', '..', 'fixtures', 'html', 'site-tf1');

/** Paragraphes du bandeau TF1+ (texte fourni comme cas de test, repris sans modification). */
function tf1Paragraphs(): string[] {
  const dom = new JSDOM(readFileSync(join(SITE, 'index.html'), 'utf8'));
  return Array.from(dom.window.document.querySelectorAll('#didomi-notice-text p')).map((p) =>
    p.textContent.trim(),
  );
}

function byId(reports: CategoryReport[], id: CookieCategoryId): CategoryReport {
  const report = reports.find((r) => r.id === id);
  if (!report) throw new Error(`catégorie absente : ${id}`);
  return report;
}

describe('catégories de cookies : cas TF1+', () => {
  const banner = bannerDocument(tf1Paragraphs(), 'https://www.tf1.fr/');
  const reports = explainCategories([{ id: 'banner', doc: banner }]);

  it('repère les catégories annoncées par le bandeau', () => {
    expect(reports.map((r) => r.id)).toEqual([
      'ads',
      'third-parties',
      'account',
      'social',
      'personalization',
      'audience',
      'device',
      'essential',
    ]);
  });

  it('chaque citation est une sous-chaîne exacte du texte du bandeau', () => {
    for (const report of reports) {
      for (const quote of report.quotes) {
        expect(banner.text.slice(quote.start, quote.end)).toBe(quote.quote);
      }
    }
  });

  it('publicité : collecte, usage et refus cités depuis la page', () => {
    const ads = byId(reports, 'ads');
    expect(ads.covered).toEqual(['collected', 'use', 'refuse']);
    const refusal = ads.quotes.find((q) => q.aspects.includes('refuse'));
    expect(refusal?.quote).toBe(
      "Les contenus et les publicités présentés ne seront pas liés à vos centres d'intérêt sur TF1+.",
    );
    expect(refusal?.general).toBe(false);
  });

  it('tiers : nombre de partenaires annoncé', () => {
    expect(byId(reports, 'third-parties').partners).toBe(50);
  });

  it('mesure d’audience : refus non précisé pour elle, seul le passage général est cité', () => {
    const audience = byId(reports, 'audience');
    const refusal = audience.quotes.find((q) => q.aspects.includes('refuse'));
    expect(refusal?.general).toBe(true);
    expect(refusal?.quote).toBe(
      "En cas de refus, l'accès à certains contenus ne sera plus possible gratuitement dans certains environnements.",
    );
  });

  it('cookies techniques : conservés en cas de refus, selon la page', () => {
    const essential = byId(reports, 'essential');
    expect(essential.quotes[0]?.quote).toBe(
      'Seuls les cookies/traceurs techniques seront déposés et lus sur votre terminal.',
    );
    expect(essential.covered).toEqual(['refuse']);
  });

  it('« le choix d’accepter ou de refuser » n’est pas un passage sur le refus', () => {
    const thirdParties = byId(reports, 'third-parties');
    const quote = thirdParties.quotes.find((q) => q.quote.includes('50 tiers'));
    expect(quote?.aspects).toEqual(['collected', 'use']);
  });
});

describe('catégories de cookies : cas généraux', () => {
  it('une catégorie absente du texte mais présente dans les cases est retenue, sans citation', () => {
    const doc = bannerDocument(['Nous utilisons des cookies.'], 'https://example.invalid/');
    const reports = explainCategories(
      [{ id: 'banner', doc }],
      [{ title: 'Géolocalisation', checked: true }],
    );
    expect(reports).toEqual([
      {
        id: 'geolocation',
        inText: false,
        inToggles: true,
        toggles: [{ title: 'Géolocalisation', checked: true }],
        quotes: [],
        covered: [],
      },
    ]);
  });

  it('la politique cookies complète ce que le bandeau ne dit pas', () => {
    const banner = bannerDocument(
      [
        'Avec votre accord, nous utilisons des cookies de mesure d’audience afin de produire des statistiques.',
      ],
      'https://example.invalid/',
    );
    const policy = buildDocument(
      [
        {
          text: 'Si vous refusez ces cookies de mesure d’audience, nos statistiques seront moins précises.',
        },
      ],
      { url: 'https://example.invalid/cookies', title: 'Politique cookies', kind: 'html' },
    );
    const [audience] = explainCategories([
      { id: 'banner', doc: banner },
      { id: 'doc:cookies', doc: policy },
    ]);
    expect(audience?.id).toBe('audience');
    expect(audience?.quotes.map((q) => q.source)).toEqual(['banner', 'doc:cookies']);
    expect(audience?.covered).toContain('refuse');
  });

  it('anglais : catégories reconnues', () => {
    expect(
      categoriesIn(
        'We and our 120 partners store and/or access information on a device for personalised ads and audience measurement.',
      ),
    ).toEqual(['ads', 'third-parties', 'audience', 'device']);
  });
});
