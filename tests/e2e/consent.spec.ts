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
