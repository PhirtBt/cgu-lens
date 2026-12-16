import { describe, expect, it } from 'vitest';
import {
  ToggleRefusedError,
  UnsafeTargetError,
  applyProtectiveDefaults,
  assertSafeToggle,
  isChecked,
  planProtectiveDefaults,
  scanConsent,
  setToggle,
  undoAll,
  undoChange,
  type Asymmetry,
  type ConsentScan,
} from '../../../src/consent/consent';
import { UI_HOST_ID } from '../../../src/shared/dom';
import {
  FORBIDDEN_SELECTOR,
  deepElements,
  openFixture,
  openHtml,
  recordInteractions,
  type FixturePage,
  type Recorder,
} from './page';

interface CmpCase {
  file: string;
  url: string;
  cmp: string | null;
  tcf?: boolean;
  /** Libellés décochés, dans l'ordre de la page. */
  unchecked: string[];
  /** Libellés jamais touchés (essentiels, déjà décochés, inconnus, CGU). */
  untouched: string[];
  validate: string | null;
  asymmetries?: Asymmetry[];
  cookieWall?: boolean;
}

const CASES: CmpCase[] = [
  {
    file: 'onetrust.html',
    url: 'https://recettes.exemple.invalid/',
    cmp: 'onetrust',
    tcf: true,
    unchecked: [
      'Cookies de performance',
      'Cookies de fonctionnalité',
      'Cookies de ciblage',
      'Intérêt légitime : mesurer la performance des contenus',
    ],
    untouched: ['Cookies strictement nécessaires', 'Cookies de réseaux sociaux'],
    validate: 'Confirmer mes choix',
  },
  {
    file: 'didomi.html',
    url: 'https://actu.exemple.invalid/',
    cmp: 'didomi',
    unchecked: [
      'Mesure d’audience',
      'Publicités et contenus personnalisés',
      'Stocker et/ou accéder à des informations sur un appareil',
    ],
    untouched: [],
    validate: 'Enregistrer',
    asymmetries: ['reject-is-link', 'reject-smaller'],
  },
  {
    file: 'cookiebot.html',
    url: 'https://trails.example.invalid/',
    cmp: 'cookiebot',
    unchecked: ['Preferences', 'Statistics', 'Marketing'],
    untouched: ['Necessary'],
    validate: 'Allow selection',
  },
  {
    file: 'axeptio.html',
    url: 'https://the.exemple.invalid/',
    cmp: 'axeptio',
    unchecked: ['Google Analytics', 'Facebook Pixel', 'Hotjar'],
    untouched: ['Cookies nécessaires au fonctionnement du site'],
    validate: 'Non merci',
  },
  {
    file: 'usercentrics.html',
    url: 'https://city.example.invalid/',
    cmp: 'usercentrics',
    unchecked: ['Functional', 'Marketing'],
    untouched: ['Essential'],
    validate: 'Save Settings',
  },
  {
    file: 'trustarc.html',
    url: 'https://docs.example.invalid/',
    cmp: 'trustarc',
    unchecked: [],
    untouched: [],
    validate: 'Required Only',
  },
  {
    file: 'sourcepoint-frame.html',
    url: 'https://cdn.privacy-mgmt.com/index.html?message_id=123456',
    cmp: 'sourcepoint',
    unchecked: [
      'Store and/or access information on a device',
      'Use limited data to select advertising',
      'Create profiles for personalised advertising',
    ],
    untouched: ['Measure content performance'],
    validate: 'Save & exit',
  },
  {
    file: 'tarteaucitron.html',
    url: 'https://mairie.exemple.invalid/',
    cmp: 'tarteaucitron',
    unchecked: [],
    untouched: [],
    validate: '✗ Tout refuser',
  },
  {
    file: 'generic-banner.html',
    url: 'https://ceramique.exemple.invalid/',
    cmp: null,
    unchecked: ['Mesure d’audience', 'Publicité ciblée'],
    untouched: ['Cookies nécessaires', 'Vidéos intégrées'],
    validate: 'Enregistrer mes choix',
    asymmetries: ['reject-is-link', 'reject-smaller'],
  },
  {
    file: 'cookie-wall.html',
    url: 'https://quotidien.exemple.invalid/',
    cmp: null,
    unchecked: [],
    untouched: [],
    validate: null,
    asymmetries: ['no-reject'],
    cookieWall: true,
  },
  {
    file: 'signup-form.html',
    url: 'https://exemple.invalid/inscription',
    cmp: null,
    unchecked: [
      'Je souhaite recevoir la newsletter et les bons plans',
      'J’accepte que mes coordonnées soient transmises à des partenaires commerciaux',
    ],
    untouched: [
      'J’accepte les conditions générales d’utilisation et la politique de confidentialité',
    ],
    validate: null,
  },
  {
    file: 'account-settings.html',
    url: 'https://exemple.invalid/compte/preferences',
    cmp: null,
    unchecked: [],
    untouched: [],
    validate: null,
  },
];

function toggleStates(scan: ConsentScan): Map<Element, boolean> {
  return new Map(scan.toggles.map((toggle) => [toggle.element, isChecked(toggle.element)]));
}

/** Preuve demandée : aucun clic sur un bouton, un lien ou la case des CGU, aucun envoi. */
function expectNoForbiddenInteraction(
  page: FixturePage,
  recorder: Recorder,
  allowed: ReadonlySet<Element>,
): void {
  const clicked = recorder.clicked();
  const forbidden = new Set(deepElements(page, FORBIDDEN_SELECTOR));
  expect(clicked.filter((element) => forbidden.has(element))).toEqual([]);
  expect(clicked.filter((element) => !allowed.has(element))).toEqual([]);
  expect(recorder.submitted).toEqual([]);
  expect(recorder.programmaticSubmits()).toBe(0);
}

describe('choix protecteurs sur les maquettes de CMP', () => {
  for (const testCase of CASES) {
    it(`${testCase.file} : décoche le non-essentiel sans cliquer sur aucun bouton, puis annule tout`, async () => {
      const page = openFixture(testCase.file, testCase.url);
      const recorder = recordInteractions(page);
      const scan = scanConsent(page.doc, { shadowOpener: page.shadowOpener });

      expect(scan.cmp?.id ?? null).toBe(testCase.cmp);
      expect(scan.tcf).toBe(testCase.tcf ?? false);
      expect(scan.cookieWall).toBe(testCase.cookieWall ?? false);
      expect(scan.asymmetries).toEqual(testCase.asymmetries ?? []);
      // L'analyse seule ne modifie rien et n'émet aucun événement.
      expect(recorder.clicked()).toEqual([]);

      const before = toggleStates(scan);
      const plan = planProtectiveDefaults(scan);
      expect(plan.map((toggle) => toggle.label)).toEqual(testCase.unchecked);

      const report = await applyProtectiveDefaults(scan);
      expect(report.failed).toEqual([]);
      expect(report.changes.map((change) => change.label)).toEqual(testCase.unchecked);
      for (const change of report.changes) {
        expect(isChecked(change.element)).toBe(false);
        expect(change.from).toBe(true);
        expect(change.to).toBe(false);
      }
      for (const label of testCase.untouched) {
        const toggle = scan.toggles.find((t) => t.label === label);
        expect(toggle, label).toBeDefined();
        if (toggle) expect(isChecked(toggle.element)).toBe(before.get(toggle.element));
      }
      expect(report.validateButton?.label ?? null).toBe(testCase.validate);

      const planned = new Set(plan.map((toggle) => toggle.element));
      expectNoForbiddenInteraction(page, recorder, planned);

      expect(await undoAll(report.changes)).toBe(true);
      expect(report.changes.every((change) => change.undone)).toBe(true);
      for (const [element, checked] of before) expect(isChecked(element)).toBe(checked);
      expectNoForbiddenInteraction(page, recorder, planned);

      // Une deuxième passe ne trouve plus rien à faire une fois les choix appliqués.
      await applyProtectiveDefaults(scanConsent(page.doc, { shadowOpener: page.shadowOpener }));
      const again = await applyProtectiveDefaults(
        scanConsent(page.doc, { shadowOpener: page.shadowOpener }),
      );
      expect(again.changes).toEqual([]);
    });
  }

  it('sourcepoint.html : reconnaît la CMP dans la page hôte, dont l’interface est dans un cadre', () => {
    const page = openFixture('sourcepoint.html', 'https://news.example.invalid/');
    const scan = scanConsent(page.doc, { shadowOpener: page.shadowOpener });
    expect(scan.cmp?.id).toBe('sourcepoint');
    expect(scan.tcf).toBe(true);
    expect(scan.containers).toEqual([]);
    expect(scan.toggles).toEqual([]);
  });

  it('un bandeau masqué (choix déjà enregistré) n’est plus touché', async () => {
    const page = openFixture('didomi.html', 'https://actu.exemple.invalid/');
    const host = page.doc.getElementById('didomi-host');
    host?.setAttribute('style', 'display: none');
    const scan = scanConsent(page.doc, { shadowOpener: page.shadowOpener });
    expect(scan.containers).toEqual([]);
    expect((await applyProtectiveDefaults(scan)).changes).toEqual([]);
  });

  it('annule une seule modification sans toucher aux autres', async () => {
    const page = openFixture('didomi.html', 'https://actu.exemple.invalid/');
    const report = await applyProtectiveDefaults(
      scanConsent(page.doc, { shadowOpener: page.shadowOpener }),
    );
    expect(report.changes).toHaveLength(3);
    const [first, second, third] = report.changes;
    if (!first || !second || !third) throw new Error('trois modifications attendues');
    expect(await undoChange(second)).toBe(true);
    expect(isChecked(second.element)).toBe(true);
    expect(second.undone).toBe(true);
    expect(isChecked(first.element)).toBe(false);
    expect(isChecked(third.element)).toBe(false);
    expect(await undoAll(report.changes)).toBe(true);
    expect(report.changes.map((change) => isChecked(change.element))).toEqual([true, true, true]);
  });
});

describe('cases contrôlées par un framework', () => {
  it('passe par l’activation native pour qu’un état interne (React) suive, et signale un refus', async () => {
    const page = openFixture('controlled-form.html', 'https://example.invalid/register');
    const recorder = recordInteractions(page);
    const scan = scanConsent(page.doc, { shadowOpener: page.shadowOpener });
    expect(scan.toggles.map((toggle) => [toggle.label, toggle.kind])).toEqual([
      ['I agree to the Terms of Service', 'terms-acceptance'],
      ['Send me special offers and the newsletter', 'marketing-optin'],
      ['Receive promotional e-mails from our partners', 'marketing-optin'],
    ]);
    const report = await applyProtectiveDefaults(scan);
    expect(report.changes.map((change) => [change.label, change.method])).toEqual([
      ['Send me special offers and the newsletter', 'activation'],
    ]);
    // L'état interne du framework a suivi : la case ne sera pas recochée au prochain rendu.
    expect(page.mock.state('offers')).toBe(false);
    expect(report.failed.map((failure) => [failure.toggle.label, failure.reason])).toEqual([
      ['Receive promotional e-mails from our partners', 'refused'],
    ]);
    const terms = page.doc.getElementById('terms');
    if (!terms) throw new Error('case CGU absente');
    expect(isChecked(terms)).toBe(false);
    expectNoForbiddenInteraction(
      page,
      recorder,
      new Set(planProtectiveDefaults(scan).map((t) => t.element)),
    );

    expect(await undoAll(report.changes)).toBe(true);
    expect(page.mock.state('offers')).toBe(true);
  });

  it('lève ToggleRefusedError quand la page recoche la case', async () => {
    const page = openFixture('controlled-form.html', 'https://example.invalid/register');
    const box = page.doc.getElementById('partner-mail');
    if (!box) throw new Error('case absente');
    await expect(setToggle(box, false)).rejects.toBeInstanceOf(ToggleRefusedError);
    expect(isChecked(box)).toBe(true);
  });
});

describe('garde : seules les cases de finalité peuvent être activées', () => {
  const FIXTURES = CASES.map((c) => [c.file, c.url] as const).concat([
    ['controlled-form.html', 'https://example.invalid/register'],
    ['sourcepoint.html', 'https://news.example.invalid/'],
  ]);

  it('refuse tous les boutons, liens et contrôles d’envoi de toutes les maquettes, sans émettre de clic', async () => {
    let checked = 0;
    for (const [file, url] of FIXTURES) {
      const page = openFixture(file, url);
      const recorder = recordInteractions(page);
      for (const element of deepElements(page, FORBIDDEN_SELECTOR)) {
        expect(
          () => {
            assertSafeToggle(element);
          },
          `${file} : ${element.outerHTML.slice(0, 80)}`,
        ).toThrow(UnsafeTargetError);
        await expect(setToggle(element, false)).rejects.toBeInstanceOf(UnsafeTargetError);
        await expect(setToggle(element, true)).rejects.toBeInstanceOf(UnsafeTargetError);
        checked++;
      }
      expect(recorder.clicked(), file).toEqual([]);
      expect(recorder.submitted, file).toEqual([]);
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('refuse la case « J’accepte les CGU », même pour la cocher', async () => {
    const page = openFixture('signup-form.html', 'https://exemple.invalid/inscription');
    const recorder = recordInteractions(page);
    const terms = page.doc.querySelector('input[name="cgu"]');
    if (!terms) throw new Error('case CGU absente');
    expect(() => {
      assertSafeToggle(terms);
    }).toThrow(expect.objectContaining({ reason: 'terms-acceptance' }));
    await expect(setToggle(terms, true)).rejects.toBeInstanceOf(UnsafeTargetError);
    expect(isChecked(terms)).toBe(false);
    expect(recorder.clicked()).toEqual([]);
  });

  const TRAPS: [string, string, string][] = [
    [
      'interrupteur dans un lien',
      '<a href="/suite"><span id="t" role="switch" aria-checked="true" aria-label="Publicité"></span></a>',
      'activating-ancestor',
    ],
    [
      'interrupteur dans l’étiquette de la case des CGU',
      '<label><input type="checkbox" /> J’accepte les CGU <span id="t" role="switch" aria-checked="true" aria-label="Publicité"></span></label>',
      'activating-ancestor',
    ],
    [
      'bouton d’envoi déguisé en interrupteur',
      '<form action="/envoi"><button id="t" role="switch" aria-checked="true" aria-label="Publicité"></button></form>',
      'submit-control',
    ],
    [
      'interrupteur « Tout accepter »',
      '<div id="t" role="switch" aria-checked="false" aria-label="Tout accepter"></div>',
      'validation-label',
    ],
    [
      'interrupteur désactivé',
      '<div id="t" role="switch" aria-checked="true" aria-disabled="true" aria-label="Publicité"></div>',
      'disabled',
    ],
    [
      'bouton radio',
      '<input id="t" type="radio" checked aria-label="Publicité" />',
      'not-a-toggle',
    ],
    [
      'élément SVG avec un rôle d’interrupteur',
      '<svg><g id="t" role="switch" aria-checked="true" aria-label="Publicité"></g></svg>',
      'not-html',
    ],
    [
      'interface de l’extension',
      `<div id="${UI_HOST_ID}"><input id="t" type="checkbox" checked aria-label="Publicité" /></div>`,
      'own-ui',
    ],
  ];

  for (const [name, html, reason] of TRAPS) {
    it(`refuse : ${name}`, async () => {
      const page = openHtml(`<!doctype html><body>${html}</body>`, 'https://exemple.invalid/');
      const recorder = recordInteractions(page);
      const target = page.doc.getElementById('t');
      if (!target) throw new Error('cible absente');
      expect(() => {
        assertSafeToggle(target);
      }).toThrow(expect.objectContaining({ reason }));
      await expect(setToggle(target, false)).rejects.toBeInstanceOf(UnsafeTargetError);
      expect(recorder.clicked()).toEqual([]);
      expect(recorder.submitted).toEqual([]);
    });
  }
});

describe('contrôle de l’enregistreur : la preuve ne doit pas être vide', () => {
  it('voit un clic sur un bouton situé dans un Shadow DOM fermé', () => {
    const page = openFixture('usercentrics.html', 'https://city.example.invalid/');
    const recorder = recordInteractions(page);
    const [accept] = deepElements(page, '[data-testid="uc-accept-all-button"]');
    if (!accept) throw new Error('bouton absent');
    (accept as HTMLElement).click();
    expect(recorder.clicked()).toEqual([accept]);
  });

  it('voit un envoi de formulaire, par bouton ou par script', () => {
    const page = openFixture('signup-form.html', 'https://exemple.invalid/inscription');
    page.doc.addEventListener('submit', (event) => {
      event.preventDefault();
    });
    const recorder = recordInteractions(page);
    const form = page.doc.querySelector('form');
    const submit = form?.querySelector('button[type="submit"]');
    if (!form || !submit) throw new Error('formulaire absent');
    // Sans cela, la validation du formulaire (case des CGU requise) bloque l'envoi.
    form.noValidate = true;
    (submit as HTMLElement).click();
    form.requestSubmit();
    expect(recorder.submitted).toEqual([form]);
    expect(recorder.programmaticSubmits()).toBe(1);
  });
});
