/**
 * Pop-up dans la page, avec l'extension réelle : clic sur l'icône → titre-verdict, 1 à 3
 * mots-clés et un gros bouton « Minimum » ; « Minimum » refuse sans jamais accepter, la page
 * reste utilisable, « Annuler » efface le choix ; « Masquer le bandeau » ne clique rien ;
 * « Détails » ouvre le panneau latéral.
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import {
  ROOT,
  attachToSidePanel,
  clickExtensionIcon,
  clickInPopup,
  interactionsOf,
  launchWithExtension,
  popupInfo,
  recordInteractions,
  screenshotPopup,
  startBlockingProxy,
  startFixtureServer,
  waitForPopup,
  waitForSummary,
  waitForVerdict,
  type BlockingProxy,
  type ExtensionBrowser,
  type FixtureServer,
} from './harness';

const SCREENSHOTS = join(ROOT, 'docs', 'screenshots');

let server: FixtureServer;
let proxy: BlockingProxy;
let browser: ExtensionBrowser;

test.beforeAll(async () => {
  server = await startFixtureServer();
  proxy = await startBlockingProxy();
  browser = await launchWithExtension(proxy.port);
});

test.afterAll(async () => {
  await browser.close();
  await proxy.close();
  await server.close();
});

async function open(path: string): Promise<Page> {
  const page = await browser.context.newPage();
  await recordInteractions(page);
  await page.goto(`${server.origin}${path}`);
  return page;
}

test('TF1+ : le pop-up donne le verdict en quelques mots et un seul gros bouton', async () => {
  const page = await open('/html/site-tf1/index.html');
  const tabId = await clickExtensionIcon(browser, page);
  const popup = await waitForPopup(page, 20_000, browser);
  await screenshotPopup(page, join(SCREENSHOTS, 'popup-tf1.png'));
  const verdict = await waitForVerdict(browser, tabId);
  console.log(JSON.stringify({ popup, verdict }, null, 2));
  expect(popup.keywords.length).toBeLessThanOrEqual(3);
  expect(popup.text).toContain('Minimum');
  expect(popup.text).toContain('Détails');
  // Rien n'a été cliqué dans la page tant que la personne n'a pas cliqué sur « Minimum ».
  expect((await interactionsOf(page)).clicks).toEqual([]);
});

test('TF1+ : « Minimum » refuse, la page reste utilisable, « Annuler » efface le choix', async () => {
  const page = await open('/html/site-tf1/index.html?minimum');
  await clickExtensionIcon(browser, page);
  await waitForPopup(page, 20_000, browser);
  await clickInPopup(page, 'Minimum');
  await expect.poll(async () => (await popupInfo(page))?.text ?? '').toContain('Refus enregistré');
  await screenshotPopup(page, join(SCREENSHOTS, 'popup-tf1-minimum.png'));
  const interactions = await interactionsOf(page);
  expect(interactions.clicks.map((click) => click.id)).toEqual(['didomi-notice-disagree-button']);
  expect(interactions.submits).toEqual([]);
  expect(await page.locator('#didomi-host > *').count()).toBe(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('visible');
  await page.locator('#watch-link').click({ timeout: 2_000 });
  expect(page.url()).toContain('#direct');

  await clickInPopup(page, 'Annuler');
  await page.waitForLoadState('load');
  await expect.poll(() => page.locator('#didomi-notice').count(), { timeout: 10_000 }).toBe(1);
  expect(await page.evaluate(() => document.cookie)).not.toContain('didomi_token');
});

test('« Masquer le bandeau » cache le bandeau sans rien cliquer ni enregistrer', async () => {
  const page = await open('/html/site-tf1/index.html?masquer');
  await clickExtensionIcon(browser, page);
  await waitForPopup(page, 20_000, browser);
  await clickInPopup(page, 'Détails');
  await clickInPopup(page, 'Masquer le bandeau');
  await expect
    .poll(async () => (await popupInfo(page))?.text ?? '')
    .toContain('Bandeau masqué, rien n’est accepté'.replace('’', "'"));
  expect(await page.locator('#didomi-host').isVisible()).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('visible');
  expect((await interactionsOf(page)).clicks).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe('');
  await page.locator('#watch-link').click({ timeout: 2_000 });
  await clickInPopup(page, 'Réafficher le bandeau');
  await expect.poll(() => page.locator('#didomi-notice').isVisible()).toBe(true);
});

test('« Détails » ouvre le panneau latéral sur le même onglet', async () => {
  const page = await open('/html/site-tf1/index.html?details');
  const tabId = await clickExtensionIcon(browser, page);
  await waitForPopup(page, 20_000, browser);
  await clickInPopup(page, 'Détails');
  await clickInPopup(page, 'Explications et citations');
  const panel = await attachToSidePanel(browser);
  const summary = await waitForSummary(browser, tabId);
  expect(summary.phase).not.toBe('error');
  await expect.poll(() => popupInfo(page)).toBeNull();
  await panel.detach();
});
