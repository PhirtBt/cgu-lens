/**
 * PDF dans Chrome, avec l'extension réelle : PDF ouvert dans un onglet (relu une seule fois à la
 * même adresse, après le clic) et fichiers locaux choisis dans le panneau (PDF texte, chiffré,
 * copie interdite, scanné, corrompu). Aucun accès au réseau, aucune reconnaissance de caractères.
 */
import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import {
  ROOT,
  activateTab,
  attachToSidePanel,
  clickExtensionIcon,
  launchWithExtension,
  startBlockingProxy,
  startFixtureServer,
  waitForSummary,
  type BlockingProxy,
  type ExtensionBrowser,
  type FixtureServer,
  type SidePanel,
} from './harness';

const PDF_DIR = join(ROOT, 'tests', 'fixtures', 'pdf');
const LOCAL_FILE = -1;

let server: FixtureServer;
let proxy: BlockingProxy;
let browser: ExtensionBrowser;
let panel: SidePanel;

test.beforeAll(async () => {
  server = await startFixtureServer();
  proxy = await startBlockingProxy();
  browser = await launchWithExtension(proxy.port);
  // Premier clic sur l'icône, sur une page ordinaire : il ouvre le panneau latéral.
  const page = await browser.context.newPage();
  await page.goto(`${server.origin}/html/fr-login.html`);
  await waitForSummary(browser, await clickExtensionIcon(browser, page));
  panel = await attachToSidePanel(browser);
});

test.afterAll(async () => {
  await panel.detach();
  await browser.close();
  await proxy.close();
  await server.close();
});

test('PDF ouvert dans un onglet : analysé après le clic, relu au plus une fois à la même adresse', async () => {
  const page = await browser.context.newPage();
  await page.goto(`${server.origin}/html/fr-login.html`);
  await page.evaluate((url) => {
    location.href = url;
  }, `${server.origin}/pdf/fr-ngc-cgu.pdf`);
  await expect.poll(() => page.url()).toBe(`${server.origin}/pdf/fr-ngc-cgu.pdf`);
  await expect.poll(() => server.requests.includes('/pdf/fr-ngc-cgu.pdf')).toBe(true);
  const before = server.requests.filter((path) => path === '/pdf/fr-ngc-cgu.pdf').length;

  const tabId = await clickExtensionIcon(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'result', error: null, kind: 'pdf', quotesExact: true });
  expect(summary.ruleIds.length).toBeGreaterThan(0);

  const after = server.requests.filter((path) => path === '/pdf/fr-ngc-cgu.pdf').length;
  expect(after - before).toBeLessThanOrEqual(1);
  expect(proxy.attempts).toEqual([]);

  await panel.waitForText('Voir le détail');
  expect(await panel.clickButton('Voir le détail')).toBe(true);
  await panel.waitForText('Ouvrir à la page 2');
  await page.close();
});

async function analyzeLocal(file: string, screenshot?: string) {
  const blank = await browser.context.newPage();
  await blank.goto(`${server.origin}/html/fr-login.html?fichier=${file}`);
  await activateTab(browser, blank);
  await browser.worker.evaluate(
    (key) => chrome.storage.session.remove(key),
    `summary:${LOCAL_FILE}`,
  );
  await panel.waitForSelector('#pdf-file');
  await panel.setInputFiles('#pdf-file', [join(PDF_DIR, file)]);
  const summary = await waitForSummary(browser, LOCAL_FILE);
  // Capture avant de fermer l'onglet : le panneau suit ensuite l'onglet devenu actif.
  if (screenshot) await panel.screenshot(screenshot);
  await blank.close();
  return summary;
}

test('fichier PDF local en français : points relevés, citations exactes', async () => {
  const summary = await analyzeLocal(
    'fr-ngc-cgu.pdf',
    join(ROOT, 'docs', 'screenshots', 'panneau-pdf-local.png'),
  );
  expect(summary).toMatchObject({
    phase: 'result',
    kind: 'pdf',
    docType: 'terms',
    quotesExact: true,
  });
  expect(summary.ruleIds.length).toBeGreaterThan(0);
});

test('PDF chiffré : le mot de passe est demandé, aucun résumé', async () => {
  const summary = await analyzeLocal('fr-ngc-cgu-password.pdf');
  expect(summary).toMatchObject({ phase: 'error', error: 'pdf-password', ruleIds: [] });
});

test('PDF dont la copie est interdite : message explicite, aucun résumé', async () => {
  const summary = await analyzeLocal('fr-ngc-cgu-nocopy.pdf');
  expect(summary).toMatchObject({ phase: 'error', error: 'pdf-protected', ruleIds: [] });
});

test('PDF scanné sans couche texte : message explicite, pas de reconnaissance de caractères', async () => {
  const summary = await analyzeLocal('fr-ngc-cgu-scanned.pdf');
  expect(summary).toMatchObject({ phase: 'error', error: 'pdf-no-text-layer', ruleIds: [] });
});

test('PDF corrompu : message explicite, aucun résumé', async () => {
  const summary = await analyzeLocal('invalid.pdf');
  expect(summary).toMatchObject({ phase: 'error', error: 'pdf-invalid', ruleIds: [] });
  expect(proxy.attempts).toEqual([]);
});
