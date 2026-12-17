/**
 * Échelle de gravité à quatre niveaux : critères écrits, preuves exactes, pas de doublon, et des
 * notes différenciées (un bandeau conforme n'est jamais « risqué » ni « abusif »).
 */
import { describe, expect, it } from 'vitest';
import { analyzeDocument } from '../../../src/analyzer/analyze';
import { buildDocument } from '../../../src/analyzer/text';
import type { ButtonKind } from '../../../src/consent/labels';
import { verdictTitle } from '../../../src/verdict/present';
import {
  bannerFacts,
  computeVerdict,
  docFacts,
  licenseBreadth,
  type BannerInput,
  type DocFacts,
  type Level,
} from '../../../src/verdict/verdict';

function banner(
  paragraphs: string[],
  buttons: [string, ButtonKind][],
  extra: Partial<BannerInput> = {},
): BannerInput {
  return {
    paragraphs,
    buttons: buttons.map(([label, kind]) => ({ label, kind })),
    toggles: [],
    asymmetries: [],
    cookieWall: false,
    ...extra,
  };
}

const ADS_TEXT =
  'Nous et nos 120 partenaires utilisons des cookies pour la publicité personnalisée et la mesure d’audience.';

const COMPLIANT = banner(
  [ADS_TEXT],
  [
    ['Tout refuser', 'reject-all'],
    ['Paramétrer', 'settings'],
    ['Tout accepter', 'accept-all'],
  ],
);

function doc(url: string, findings: [string, string][], guarantees = false): DocFacts {
  return {
    url,
    findings: findings.map(([ruleId, quote]) => ({ ruleId, severity: 'red', quote })),
    transferGuarantees: guarantees,
  };
}

function levelOf(input: Parameters<typeof computeVerdict>[0]): Level {
  return computeVerdict(input).level;
}

describe('bandeaux de consentement', () => {
  it('bandeau conforme (refus aussi visible qu’accepter) avec publicité : « à noter », jamais plus', () => {
    const verdict = computeVerdict({ banners: [bannerFacts(COMPLIANT)], docs: [] });
    expect(verdict.level).toBe('note');
    expect(verdict.reasons.map((r) => r.id)).toEqual(['banner-ads', 'banner-partners']);
    expect(verdict.reasons.find((r) => r.id === 'banner-partners')?.count).toBe(120);
  });

  it('bandeau conforme sans publicité (mesure d’audience seule) : normal', () => {
    const facts = bannerFacts(
      banner(
        ['Nous utilisons des cookies de mesure d’audience et des cookies techniques.'],
        [
          ['Refuser', 'reject-all'],
          ['Accepter', 'accept-all'],
        ],
      ),
    );
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.level).toBe('normal');
    expect(verdictTitle(verdict)).toBe("Rien d'anormal");
    expect(verdict.keywords).toEqual([]);
  });

  it('refus caché dans les réglages : « risqué » (refus compliqué)', () => {
    const facts = bannerFacts(
      banner(
        [ADS_TEXT],
        [
          ['Accept all and visit site', 'accept-all'],
          ['Manage your tracker settings', 'settings'],
        ],
        { asymmetries: ['reject-in-settings-only'] },
      ),
    );
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.level).toBe('risky');
    expect(verdict.headline?.id).toBe('banner-hard-refusal');
    expect(verdictTitle(verdict)).toBe('Refus compliqué');
  });

  it('mur de cookies cité : « abusif », avec la phrase exacte du bandeau comme preuve', () => {
    const paragraph =
      'Pour lire nos articles, acceptez les cookies ou abonnez-vous à notre offre sans publicité. Merci.';
    const facts = bannerFacts(
      banner(
        [paragraph],
        [
          ['Accepter', 'accept-all'],
          ["S'abonner", 'purchase'],
        ],
        { cookieWall: true },
      ),
    );
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.level).toBe('abusive');
    expect(verdict.headline?.id).toBe('banner-paid-refusal');
    const quote = verdict.headline?.evidence?.quote ?? '';
    expect(quote.length).toBeGreaterThan(10);
    expect(paragraph.includes(quote)).toBe(true);
    expect(verdictTitle(verdict)).toBe('Abusif : refus payant');
  });

  it('« abusif » sans preuve citée redescend à « risqué »', () => {
    const facts = bannerFacts(
      banner(['Bienvenue.'], [['Accepter', 'accept-all']], { cookieWall: true }),
    );
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.headline?.id).toBe('banner-paid-refusal');
    expect(verdict.headline?.evidence).toBeNull();
    expect(verdict.level).toBe('risky');
  });

  it('aucun moyen de refuser la publicité : « abusif », le seul bouton proposé est cité', () => {
    const facts = bannerFacts(banner([ADS_TEXT], [["J'accepte", 'accept-all']]));
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.level).toBe('abusive');
    expect(verdict.headline?.id).toBe('banner-no-refusal');
    expect(verdict.headline?.evidence?.quote).toBe("J'accepte");
  });

  it('bandeau d’information (« OK ») sans traceur facultatif annoncé : normal', () => {
    const facts = bannerFacts(
      banner(['Ce site utilise des cookies techniques nécessaires.'], [['OK', 'accept-all']]),
    );
    expect(computeVerdict({ banners: [facts], docs: [] }).level).toBe('normal');
  });

  it('refus pénalisé (cas TF1+) : « risqué », la phrase qui l’annonce est citée telle quelle', () => {
    const penalty =
      "En cas de refus, l'accès à certains contenus ne sera plus possible gratuitement dans certains environnements.";
    const paragraph = `Vous avez le choix d'accepter ou de refuser. ${penalty} Seuls les cookies techniques seront déposés.`;
    const facts = bannerFacts(
      banner(
        [paragraph, 'de la part de 50 tiers, publicité personnalisée'],
        [
          ['PARAMÉTRER VOS CHOIX', 'settings'],
          ['TOUT REFUSER', 'reject-all'],
          ['TOUT ACCEPTER', 'accept-all'],
        ],
      ),
    );
    const verdict = computeVerdict({ banners: [facts], docs: [] });
    expect(verdict.level).toBe('risky');
    expect(verdict.headline?.id).toBe('banner-penalized-refusal');
    expect(verdict.headline?.evidence?.quote).toBe(penalty);
    expect(paragraph.includes(penalty)).toBe(true);
  });
});

/** Phrases réelles relevées lors des essais du 17/12/2026 (voir docs/sites-reels). */
const TEMU_LICENSE =
  '6.2 For all User Submissions, you grant us a fully-paid, royalty-free, perpetual, irrevocable, non-exclusive, transferable, sublicensable, worldwide right and license to use, license, store, display, reproduce, modify, adapt, publish, translate, create derivative works';
const GITHUB_LICENSE =
  "By making a repository public, you grant other Users a nonexclusive, worldwide license to use, display, perform and reproduce (by forking) Your Content through the Service as permitted by GitHub's functionality.";
const RUBYGEMS_LICENSE =
  'You grant to Provider a non-exclusive, worldwide, royalty-free, perpetual, license (including the right to sublicense) to use, host, store, cache, reproduce, publish, display, perform, distribute, and transmit Your Content for the purpose of operating, promoting, and improving the Service.';
const BAN_NO_NOTICE =
  'L’IGN et l’ANCT se réservent également la faculté de modifier à tout moment et sans préavis les présentes conditions d’utilisation.';
const DOCTOLIB_ANYTIME = 'Doctolib est libre de modifier les présentes CU à tout moment,';
const HEX_ARCHIVES =
  'After that we remove both and keep the rest indefinitely, because the download counts we publish for every past day are derived from them.';
/** OpenTermsArchive/vlopses-us-versions, X/Terms of Service.md : phrase plus longue qu'une citation. */
const X_LICENSE =
  'In choosing to submit, input, create, generate, post, or display Content on or through the Services, you grant us a worldwide, non-exclusive, royalty-free license (with the right to sublicense) to use, copy, reproduce, process, adapt, modify, publish, transmit, display, upload, download, and distribute such Content, including anything referenced therein, in any and all media or distribution methods now known or later developed, for any purpose.';

describe('calibrage sur des textes réels', () => {
  it('licence : cession large (abusif), licence étendue (risqué) ou licence d’hébergement (à noter)', () => {
    expect(licenseBreadth(TEMU_LICENSE)).toBeGreaterThanOrEqual(3);
    expect(licenseBreadth('perpetual license with the right to sublicense')).toBe(2);
    // Perpétuelle et sous-licenciable, mais pour faire fonctionner le service : à noter.
    expect(licenseBreadth(RUBYGEMS_LICENSE)).toBe(1);
    expect(licenseBreadth(GITHUB_LICENSE)).toBe(0);
    const level = (quote: string) =>
      computeVerdict({
        banners: [],
        docs: [doc('https://a/t', [['content-license-broad', quote]])],
      }).reasons[0];
    expect(level(TEMU_LICENSE)).toMatchObject({ id: 'content-license', level: 'abusive' });
    expect(level('perpetual license with the right to sublicense')).toMatchObject({
      id: 'content-license-wide',
      level: 'risky',
    });
    expect(level(RUBYGEMS_LICENSE)).toMatchObject({ id: 'content-license-service', level: 'note' });
    expect(level(GITHUB_LICENSE)).toMatchObject({ id: 'content-license-service', level: 'note' });
  });

  it('licence : l’étendue se juge sur toute la phrase quand la citation n’en est qu’une fenêtre (X)', () => {
    const source = buildDocument(
      [
        {
          text: 'These terms govern your use of the service and explain your rights and our obligations in plain language. '.repeat(
            3,
          ),
        },
        { text: X_LICENSE },
      ],
      { url: 'https://x.example/tos', title: 'Terms', kind: 'html' },
    );
    const facts = docFacts(source, analyzeDocument(source, { language: 'en' }));
    const license = facts.findings.find((f) => f.ruleId === 'content-license-broad');
    // La fenêtre citée s'arrête avant « in any and all media … for any purpose ».
    expect(license?.quote.includes('for any purpose')).toBe(false);
    expect(license?.context).toBe(X_LICENSE);
    expect(licenseBreadth(license?.quote ?? '')).toBe(1);
    expect(computeVerdict({ banners: [], docs: [facts] }).reasons).toContainEqual(
      expect.objectContaining({ id: 'content-license-wide', level: 'risky' }),
    );
  });

  it('licence : « abusif » exige les marques dans la citation affichée ; la finalité limitée compte partout', () => {
    const longTail = `${'x'.repeat(10)} for the purpose of operating the Service.`;
    expect(licenseBreadth(TEMU_LICENSE, `${TEMU_LICENSE} ${longTail}`)).toBe(3);
    const verdict = computeVerdict({
      banners: [],
      docs: [
        {
          url: 'https://a/t',
          findings: [
            {
              ruleId: 'content-license-broad',
              severity: 'red',
              quote: 'you grant us a worldwide licence',
              context: 'you grant us a worldwide licence, perpetual, irrevocable and transferable',
            },
          ],
          transferGuarantees: false,
        },
      ],
    });
    // Trois marques dans la phrase mais aucune dans la citation : pas de preuve affichée, risqué.
    expect(verdict.reasons[0]).toMatchObject({ id: 'content-license-wide', level: 'risky' });
  });

  it('modification : « sans préavis » écrit en toutes lettres = abusif ; « à tout moment » seul = risqué', () => {
    const explicit = computeVerdict({
      banners: [],
      docs: [doc('https://a/cgu', [['unilateral-change', BAN_NO_NOTICE]])],
    });
    expect(explicit.headline).toMatchObject({ id: 'unannounced-changes', level: 'abusive' });
    expect(verdictTitle(explicit)).toBe('Abusif : changements sans préavis');
    const anytime = computeVerdict({
      banners: [],
      docs: [doc('https://a/cu', [['unilateral-change', DOCTOLIB_ANYTIME]])],
    });
    expect(anytime.headline).toMatchObject({ id: 'changes-anytime', level: 'risky' });
    expect(verdictTitle(anytime)).toBe('Changements à tout moment');
  });

  it('données gardées sans limite après retrait de ce qui identifie : à noter', () => {
    const verdict = computeVerdict({
      banners: [],
      docs: [doc('https://a/p', [['unlimited-retention', HEX_ARCHIVES]])],
    });
    expect(verdict.headline).toMatchObject({ id: 'kept-forever-anonymised', level: 'note' });
  });

  it('un même sujet n’apparaît qu’une fois, sous sa forme la plus grave', () => {
    const verdict = computeVerdict({
      banners: [],
      docs: [
        doc('https://a/t', [
          ['content-license-broad', TEMU_LICENSE],
          ['unilateral-change', DOCTOLIB_ANYTIME],
        ]),
        doc('https://a/p', [
          ['content-license-broad', GITHUB_LICENSE],
          ['unilateral-change', BAN_NO_NOTICE],
        ]),
      ],
    });
    expect(verdict.reasons.map((r) => r.id)).toEqual(['content-license', 'unannounced-changes']);
  });

  it('transfert hors UE : l’article 46 du RGPD cité compte comme garantie', () => {
    const text =
      'Doctolib peut avoir recours à des prestataires se situant hors de l’Union européenne. Doctolib veille à ce que les mesures nécessaires soient mises en place conformément aux articles 46, paragraphes 2 et 3 du RGPD.';
    const source = buildDocument([{ text }], { url: 'https://a/p', title: '', kind: 'html' });
    expect(docFacts(source, analyzeDocument(source, { language: 'fr' })).transferGuarantees).toBe(
      true,
    );
  });
});

describe('documents', () => {
  it('suivi inter-sites et revente : « risqué » ; le suivi passe à « à noter » si le bandeau est conforme', () => {
    const privacy = doc('https://ex.fr/confidentialite', [
      ['cross-site-tracking', 'nous suivons votre navigation sur d’autres sites'],
      ['data-sale-sharing', 'nous vendons vos données à des annonceurs'],
    ]);
    const alone = computeVerdict({ banners: [], docs: [privacy] });
    expect(alone.level).toBe('risky');
    const withBanner = computeVerdict({ banners: [bannerFacts(COMPLIANT)], docs: [privacy] });
    expect(withBanner.reasons.find((r) => r.id === 'cross-site-tracking')?.level).toBe('note');
    expect(withBanner.reasons.find((r) => r.id === 'data-sale')?.level).toBe('risky');
  });

  it('renonciation aux recours citée : « abusif », titre « Abusif : recours supprimés »', () => {
    const verdict = computeVerdict({
      banners: [],
      docs: [doc('https://ex.com/terms', [['mandatory-arbitration', 'binding arbitration']])],
    });
    expect(verdict.level).toBe('abusive');
    expect(verdictTitle(verdict)).toBe('Abusif : recours supprimés');
  });

  it('un motif cité sans texte (citation vide) n’est jamais « abusif »', () => {
    const verdict = computeVerdict({
      banners: [],
      docs: [doc('https://ex.com/terms', [['unlimited-retention', '']])],
    });
    expect(verdict.level).toBe('risky');
  });

  it('pas de doublon : un même motif dans deux documents n’apparaît qu’une fois', () => {
    const verdict = computeVerdict({
      banners: [],
      docs: [
        doc('https://ex.com/terms', [['class-action-waiver', 'waive any class action']]),
        doc('https://ex.com/privacy', [
          ['mandatory-arbitration', 'binding arbitration'],
          ['class-action-waiver', 'class action waiver'],
        ]),
      ],
    });
    expect(verdict.reasons.map((r) => r.id)).toEqual(['waived-remedies']);
  });

  it('modification unilatérale annoncée à l’avance : pas un motif', () => {
    const terms = doc('https://ex.com/terms', [
      ['unilateral-change', 'we may modify these terms'],
      ['notice-before-change', 'we will notify you 30 days before'],
    ]);
    expect(computeVerdict({ banners: [], docs: [terms] }).level).toBe('normal');
  });

  it('transfert hors UE : « à noter » avec garanties citées, « risqué » sans', () => {
    const quote = 'vos données peuvent être transférées aux États-Unis';
    const framed = doc('https://ex.fr/a', [['transfer-outside-eu', quote]], true);
    const bare = doc('https://ex.fr/b', [['transfer-outside-eu', quote]], false);
    expect(levelOf({ banners: [], docs: [framed] })).toBe('note');
    expect(levelOf({ banners: [], docs: [bare] })).toBe('risky');
    const both = computeVerdict({ banners: [], docs: [framed, bare] });
    expect(both.reasons.map((r) => r.id)).toEqual(['outside-eu']);
  });

  it('clauses contractuelles ordinaires (responsabilité, droit applicable) : normal', () => {
    const terms = doc('https://ex.com/terms', [
      ['liability-limitation', 'our liability is limited'],
      ['foreign-law', 'governed by the laws of Delaware'],
    ]);
    expect(levelOf({ banners: [], docs: [terms] })).toBe('normal');
  });

  it('mots-clés : au plus 3, sans répéter le titre', () => {
    const verdict = computeVerdict({
      banners: [bannerFacts(COMPLIANT)],
      docs: [
        doc('https://ex.com/p', [
          ['data-sale-sharing', 'sell your data'],
          ['transfer-outside-eu', 'transferred to the US'],
          ['auto-renewal', 'renews automatically'],
          ['partner-sharing', 'shared with partners'],
        ]),
      ],
    });
    expect(verdict.keywords.length).toBe(3);
    expect(verdict.keywords).not.toContain(verdict.headline);
  });

  it('les preuves des documents sont des sous-chaînes exactes du texte analysé', () => {
    const text = [
      'Terms of Service. These terms govern your use of our website and of the services we provide to you.',
      'Any dispute shall be resolved by binding arbitration on an individual basis, and you waive any right to participate in a class action.',
      'We may retain your data indefinitely. Please read these terms carefully before using the service.',
    ].join(' ');
    const source = buildDocument([{ text }], {
      url: 'https://ex.com/terms',
      title: 'Terms',
      kind: 'html',
    });
    const result = analyzeDocument(source, { language: 'en' });
    const facts = docFacts(source, result);
    const verdict = computeVerdict({ banners: [], docs: [facts] });
    expect(verdict.level).toBe('abusive');
    for (const reason of verdict.reasons) {
      expect(reason.evidence).not.toBeNull();
      expect(source.text.includes(reason.evidence?.quote ?? '\u0000')).toBe(true);
    }
  });
});

describe('différenciation', () => {
  it('13 situations types donnent les 4 niveaux, et aucun bandeau conforme n’est rouge', () => {
    const cases: { name: string; level: Level; input: Parameters<typeof computeVerdict>[0] }[] = [
      { name: 'page sans rien', level: 'normal', input: { banners: [], docs: [] } },
      {
        name: 'bandeau conforme, audience seule',
        level: 'normal',
        input: {
          banners: [
            bannerFacts(
              banner(
                ['Cookies de mesure d’audience.'],
                [
                  ['Refuser', 'reject-all'],
                  ['Accepter', 'accept-all'],
                ],
              ),
            ),
          ],
          docs: [],
        },
      },
      {
        name: 'bandeau conforme, publicité',
        level: 'note',
        input: { banners: [bannerFacts(COMPLIANT)], docs: [] },
      },
      {
        name: 'CGU standard',
        level: 'normal',
        input: { banners: [], docs: [doc('https://a/t', [['liability-limitation', 'x']])] },
      },
      {
        name: 'abonnement',
        level: 'note',
        input: { banners: [], docs: [doc('https://a/t', [['auto-renewal', 'renews']])] },
      },
      {
        name: 'refus caché',
        level: 'risky',
        input: {
          banners: [
            bannerFacts(
              banner(
                [ADS_TEXT],
                [
                  ['Accepter', 'accept-all'],
                  ['Gérer', 'settings'],
                ],
                {
                  asymmetries: ['reject-in-settings-only'],
                },
              ),
            ),
          ],
          docs: [],
        },
      },
      {
        name: 'revente',
        level: 'risky',
        input: { banners: [], docs: [doc('https://a/p', [['data-sale-sharing', 'sell']])] },
      },
      {
        name: 'mur de cookies',
        level: 'abusive',
        input: {
          banners: [
            bannerFacts(
              banner(['Acceptez les cookies ou abonnez-vous.'], [['Accepter', 'accept-all']], {
                cookieWall: true,
              }),
            ),
          ],
          docs: [],
        },
      },
      {
        name: 'arbitrage',
        level: 'abusive',
        input: {
          banners: [],
          docs: [doc('https://a/t', [['mandatory-arbitration', 'arbitration']])],
        },
      },
      {
        name: 'conservation illimitée',
        level: 'abusive',
        input: {
          banners: [],
          docs: [doc('https://a/p', [['unlimited-retention', 'indefinitely']])],
        },
      },
      {
        name: 'cession de contenus',
        level: 'abusive',
        input: {
          banners: [],
          docs: [doc('https://a/t', [['content-license-broad', TEMU_LICENSE]])],
        },
      },
      {
        name: 'licence d’hébergement',
        level: 'note',
        input: {
          banners: [],
          docs: [doc('https://a/t', [['content-license-broad', GITHUB_LICENSE]])],
        },
      },
      {
        name: 'transfert encadré',
        level: 'note',
        input: { banners: [], docs: [doc('https://a/p', [['transfer-outside-eu', 'US']], true)] },
      },
    ];
    const levels = new Set<Level>();
    for (const item of cases) {
      expect(levelOf(item.input), item.name).toBe(item.level);
      levels.add(levelOf(item.input));
    }
    expect([...levels].sort()).toEqual(['abusive', 'normal', 'note', 'risky']);
  });
});
