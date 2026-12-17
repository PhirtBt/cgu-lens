/**
 * Le banc de test lui-même. Le mandataire bloquant voit tout ce qui sort du navigateur : pour
 * qu'une tentative de connexion désigne bien l'extension ou la page, Chrome ne doit contacter
 * aucun de ses propres services. Ces tests vérifient que le navigateur lancé par les tests garde
 * les réglages de Playwright, coupe le service de saisie automatique de Chrome, et qu'une page
 * avec formulaire de connexion ne provoque alors aucune tentative, extension comprise.
 */
import { expect, test } from '@playwright/test';
import {
  DISABLED_CHROME_FEATURES,
  clickExtensionIcon,
  launchWithExtension,
  startBlockingProxy,
  startFixtureServer,
  waitForSummary,
  type BlockingProxy,
  type ExtensionBrowser,
  type FixtureServer,
} from './harness';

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

/** Noms donnés à chaque --disable-features d'une ligne de commande de Chrome. */
function disabledOnCommandLine(commandLine: string): string[] {
  return [...commandLine.matchAll(/--disable-features=(\S+)/g)].flatMap((match) =>
    (match[1] ?? '').split(','),
  );
}

test('Chrome garde les fonctions coupées par Playwright et coupe son service de saisie automatique', async () => {
  const page = await browser.context.newPage();
  await page.goto('chrome://version');
  const commandLine = await page.locator('#command_line').innerText();
  const encoded = await page.locator('#variations-cmd').getAttribute('data-value');
  expect(encoded).toBeTruthy();
  const variations = JSON.parse(Buffer.from(encoded ?? '', 'base64').toString('utf8')) as Record<
    string,
    string | undefined
  >;
  // Fonctions réellement coupées : Chrome n'obéit qu'au dernier --disable-features.
  const effective = new Set((variations['disable-features'] ?? '').split(','));
  const expected = [...disabledOnCommandLine(commandLine), ...DISABLED_CHROME_FEATURES];
  expect(disabledOnCommandLine(commandLine)).toContain('AutofillServerCommunication');
  expect(expected.filter((name) => !effective.has(name))).toEqual([]);
  await page.close();
});

test('page avec formulaire de connexion : aucune tentative de connexion, analyse comprise', async () => {
  const page = await browser.context.newPage();
  await page.goto(`${server.origin}/html/fr-login.html`);
  await waitForSummary(browser, await clickExtensionIcon(browser, page));
  // Chrome interroge son service de saisie automatique peu après avoir lu le formulaire (quatre
  // tentatives en quatre secondes, mesurées sans ce réglage) : on laisse passer ce délai.
  await page.waitForTimeout(4_000);
  expect(proxy.attempts).toEqual([]);
  await page.close();
});
