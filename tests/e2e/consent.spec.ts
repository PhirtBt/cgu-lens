/**
 * Consentement protecteur dans Chrome, avec l'extension réelle : après un clic sur l'icône, les
 * finalités non essentielles sont décochées, aucun bouton ni lien n'est activé, aucun formulaire
 * n'est envoyé, et « Tout annuler » rétablit l'état d'origine.
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import {
  ROOT,
  attachToSidePanel,
  clickExtensionIcon,
  interactionsOf,
  launchWithExtension,
  recordInteractions,
  startBlockingProxy,
  startFixtureServer,
  waitForSummary,
  type BlockingProxy,
  type PanelSummary,
  type ExtensionBrowser,
  type FixtureServer,
  type Interactions,
  type SidePanel,
} from './harness';

const SCREENSHOTS = join(ROOT, 'docs', 'screenshots');

let server: FixtureServer;
let proxy: BlockingProxy;
let browser: ExtensionBrowser;
let panel: SidePanel | undefined;

test.beforeAll(async () => {
  server = await startFixtureServer();
  proxy = await startBlockingProxy();
  browser = await launchWithExtension(proxy.port);
});

test.afterAll(async () => {
  await panel?.detach();
  await browser.close();
  await proxy.close();
  await server.close();
});

async function sidePanel(): Promise<SidePanel> {
  panel ??= await attachToSidePanel(browser);
  return panel;
}

async function openFixture(file: string): Promise<Page> {
  const page = await browser.context.newPage();
  await recordInteractions(page);
  await page.goto(`${server.origin}/html/consent/${file}`);
  return page;
}

/** Seules interactions admises : basculer une case ou un interrupteur. */
function expectOnlyToggles(interactions: Interactions): void {
  expect(interactions.clicks.filter((click) => click.forbidden)).toEqual([]);
  for (const click of interactions.clicks) {
    const toggle =
      (click.tag === 'input' && click.type === 'checkbox') ||
      click.role === 'switch' ||
      click.role === 'checkbox';
    expect(toggle, JSON.stringify(click)).toBe(true);
  }
  expect(interactions.submits).toEqual([]);
}

function checkedStates(page: Page, ids: string[]): Promise<Record<string, boolean>> {
  return page.evaluate(
    (list) =>
      Object.fromEntries(
        list.map((id) => [id, (document.getElementById(id) as HTMLInputElement).checked]),
      ),
    ids,
  );
}

const ONETRUST = [
  'ot-group-id-C0001',
  'ot-group-id-C0002',
  'ot-group-id-C0003',
  'ot-group-id-C0004',
  'ot-group-id-C0005',
  'ot-group-id-ISF1-leg-out',
];

test('OneTrust : décoche le non-essentiel sans valider, puis « Tout annuler » rétablit', async () => {
  const page = await openFixture('onetrust.html');
  const before = await checkedStates(page, ONETRUST);
  const requestsBefore = server.requests.length;

  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.consentChanges).toBe(4);

  expect(await checkedStates(page, ONETRUST)).toEqual({
    'ot-group-id-C0001': true,
    'ot-group-id-C0002': false,
    'ot-group-id-C0003': false,
    'ot-group-id-C0004': false,
    'ot-group-id-C0005': false,
    'ot-group-id-ISF1-leg-out': false,
  });
  expectOnlyToggles(await interactionsOf(page));

  const view = await sidePanel();
  await view.waitForText('Voir le détail');
  expect(await view.clickButton('Voir le détail')).toBe(true);
  await view.waitForText('Confirmer mes choix');
  await view.screenshot(join(SCREENSHOTS, 'panneau-consentement.png'));

  expect(await view.clickButton('Tout annuler')).toBe(true);
  await expect.poll(() => checkedStates(page, ONETRUST)).toEqual(before);
  expectOnlyToggles(await interactionsOf(page));

  // Ni la page ni l'extension n'ont rien envoyé : aucune requête, aucun accès au réseau.
  expect(server.requests.slice(requestsBefore).filter((p) => p !== '/favicon.ico')).toEqual([]);
  expect(proxy.attempts).toEqual([]);
  expect(page.url()).toBe(`${server.origin}/html/consent/onetrust.html`);
  await page.close();
});

test('Usercentrics (Shadow DOM fermé) : aucun bouton activé, même dans le Shadow DOM', async () => {
  const page = await openFixture('usercentrics.html');
  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.consentChanges).toBe(2);
  const interactions = await interactionsOf(page);
  expect(interactions.clicks.length).toBeGreaterThan(0);
  expectOnlyToggles(interactions);
  expect(proxy.attempts).toEqual([]);
  await page.close();
});

test('Didomi (interrupteurs) : bascule les interrupteurs sans toucher aux boutons', async () => {
  const page = await openFixture('didomi.html');
  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.consentChanges).toBe(3);
  expectOnlyToggles(await interactionsOf(page));
  await page.close();
});

test('inscription : la case des CGU n’est jamais touchée, newsletter et partage décochés', async () => {
  const page = await openFixture('signup-form.html');
  const terms = await page.evaluate(() =>
    [...document.querySelectorAll('input[type=checkbox]')].map((input) => [
      input.id,
      (input as HTMLInputElement).checked,
    ]),
  );
  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.consentChanges).toBe(2);
  const after = await page.evaluate(() =>
    [...document.querySelectorAll('input[type=checkbox]')].map((input) => [
      input.id,
      (input as HTMLInputElement).checked,
    ]),
  );
  const termsId = await page.evaluate(
    () =>
      [...document.querySelectorAll('label')]
        .find((label) => label.textContent.includes('conditions générales'))
        ?.querySelector('input')?.id ?? null,
  );
  expect(termsId).not.toBeNull();
  expect(after.find(([id]) => id === termsId)).toEqual(terms.find(([id]) => id === termsId));
  expectOnlyToggles(await interactionsOf(page));
  await page.close();
});

test('mur de cookies : signalé, rien n’est contourné ni cliqué', async () => {
  const page = await openFixture('cookie-wall.html');
  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.consentChanges).toBe(0);
  expect((await interactionsOf(page)).clicks).toEqual([]);
  const view = await sidePanel();
  await view.waitForText("conditionne l'accès à votre accord ou à un paiement");
  await page.close();
});

test('CMP dans un cadre d’un autre site : signalée comme inaccessible en mode à la demande', async () => {
  await browser.context.route('https://cdn.privacy-mgmt.com/**', (route) =>
    route.fulfill({ path: join(ROOT, 'tests/fixtures/html/consent/sourcepoint-frame.html') }),
  );
  const page = await openFixture('sourcepoint.html');
  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.unreachable).toEqual(['https://cdn.privacy-mgmt.com (Sourcepoint)']);
  expect(summary.consentChanges).toBe(0);
  expect((await interactionsOf(page)).clicks).toEqual([]);
  await page.close();
});

test('TF1+ (Didomi) : chaque catégorie de cookies est expliquée avec le texte de la page', async () => {
  const page = await browser.context.newPage();
  await recordInteractions(page);
  await page.goto(`${server.origin}/html/site-tf1/index.html`);
  const tabId = await clickExtensionIcon(browser, page);
  await waitForSummary(browser, tabId);
  const view = await sidePanel();
  await view.waitForText('Voir le détail');
  expect(await view.clickButton('Voir le détail')).toBe(true);
  await view.waitForText('Ce que font ces cookies');
  for (const name of [
    'Publicité ciblée',
    'Partenaires (sociétés tierces)',
    'Données de votre compte',
    'Réseaux sociaux',
    'Contenus personnalisés',
    "Mesure d'audience",
    'Cookies indispensables',
  ]) {
    await view.waitForText(name);
  }
  await view.waitForText('50 sociétés annoncées');
  const details = await view.evaluate<string>(
    "[...document.querySelectorAll('#app details.category')].map((d) => d.textContent).join('\\n')",
  );
  expect(details).toContain(
    'Seuls les cookies/traceurs techniques seront déposés et lus sur votre terminal.',
  );
  expect(details).toContain('non précisé par la page');
  expect(details).toContain('dit par la page');
  // Lecture seule : aucun bouton du bandeau n'est activé.
  expect((await interactionsOf(page)).clicks).toEqual([]);
  await page.close();
});

/** Attend que le panneau publie le résultat du bouton « Minimum » pour cet onglet. */
async function waitForMinimum(tabId: number): Promise<PanelSummary['minimum']> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const summary = await waitForSummary(browser, tabId);
    if (summary.minimum.length > 0) return summary.minimum;
    if (Date.now() > deadline) throw new Error('Aucun résultat « Minimum » publié');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

test("Minimum sur TF1+ (Didomi) : un clic refuse, le site reste accessible, et s'annule", async () => {
  const page = await browser.context.newPage();
  await recordInteractions(page);
  const url = `${server.origin}/html/site-tf1/index.html`;
  // Le mandataire garde les tentatives des tests précédents (cadre Sourcepoint de la page).
  const attemptsBefore = proxy.attempts.length;
  await page.goto(url);
  const tabId = await clickExtensionIcon(browser, page);
  await waitForSummary(browser, tabId);
  const view = await sidePanel();
  await view.waitForText('Minimum');
  await view.waitForText('Garde les cookies indispensables');
  await view.waitForText("N'accepte jamais de CGU, d'achat ni de création de compte.");
  await view.screenshot(join(SCREENSHOTS, 'panneau-minimum-avant.png'));
  // Le bouton n'agit que sur clic : la lecture seule n'a rien activé dans la page.
  expect((await interactionsOf(page)).clicks).toEqual([]);

  expect(await view.clickButton('Minimum')).toBe(true);
  await view.waitForText('Minimum appliqué : le site a enregistré votre refus.');
  const [minimum] = await waitForMinimum(tabId);
  expect(minimum).toEqual({
    status: 'done',
    clicked: 'TOUT REFUSER',
    closed: true,
    changes: 0,
    written: ['cookie:didomi_token', 'local:euconsent-v2'],
  });

  // Un seul clic dans la page : « TOUT REFUSER ». Jamais « TOUT ACCEPTER », aucun envoi.
  const interactions = await interactionsOf(page);
  expect(interactions.clicks.map((click) => click.id)).toEqual(['didomi-notice-disagree-button']);
  expect(interactions.submits).toEqual([]);
  expect(
    await page.evaluate(() => (window as unknown as { __tf1Choice?: string }).__tf1Choice),
  ).toBe('refus');

  // Le site reste accessible : pas de navigation, plus de voile, défilement rendu, lien cliquable.
  expect(page.url()).toBe(url);
  expect(await page.locator('#didomi-host').count()).toBe(0);
  expect(
    await page.evaluate(() => ({
      locked: document.body.classList.contains('didomi-popup-open'),
      overflow: getComputedStyle(document.body).overflow,
    })),
  ).toEqual({ locked: false, overflow: 'visible' });
  await page.locator('#watch-link').click({ trial: true, timeout: 2_000 });
  expect(
    await page.evaluate(() => {
      const link = document.querySelector('#watch-link');
      if (!link) return false;
      const box = link.getBoundingClientRect();
      return link.contains(
        document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
      );
    }),
  ).toBe(true);

  // Avant / après : ce qui a été refusé, et pourquoi ; les cookies indispensables restent actifs.
  expect(await view.clickButton('Avant / après')).toBe(true);
  await view.waitForText('Votre choix sur ce site');
  const table = await view.evaluate<string>(
    "document.querySelector('#app table.before-after')?.innerText ?? ''",
  );
  expect(table).toContain('refus (« TOUT REFUSER »)');
  expect(table).toContain('Cookies indispensables');
  expect(table).toContain('Nécessaires au site : toujours gardés.');
  await view.waitForText('Enregistré par le site : didomi_token, euconsent-v2.');
  await view.screenshot(join(SCREENSHOTS, 'panneau-minimum-apres.png'));

  // Annuler : le choix enregistré est effacé et la page rechargée, le bandeau revient.
  const reloaded = page.waitForEvent('load');
  expect(await view.clickButton('Annuler le Minimum')).toBe(true);
  await reloaded;
  await page.locator('#didomi-notice').waitFor({ state: 'visible' });
  expect(
    await page.evaluate(() => ({
      cookie: document.cookie.includes('didomi_token'),
      stored: localStorage.getItem('euconsent-v2'),
    })),
  ).toEqual({ cookie: false, stored: null });
  await view.waitForText('Choix effacé.');
  expect(proxy.attempts.slice(attemptsBefore)).toEqual([]);
  await page.close();
});
