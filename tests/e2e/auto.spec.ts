/**
 * Mode automatique, avec l'extension réelle. La fenêtre d'autorisation de Chrome ne peut pas être
 * acceptée par un essai : on charge une copie de dist/ dont le manifeste accorde 127.0.0.1 et
 * localhost (deux sites distincts pour Chrome). Le reste est le parcours réel : réglage activé,
 * script enregistré par l'extension, pop-up ouvert seul quand la page a un bandeau ou un document
 * juridique, une fois par site, sans aucun clic dans la page.
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import {
  ROOT,
  extensionGranting,
  interactionsOf,
  launchWithExtension,
  popupInfo,
  recordInteractions,
  screenshotPopup,
  startBlockingProxy,
  startFixtureServer,
  waitForPopup,
  type BlockingProxy,
  type ExtensionBrowser,
  type FixtureServer,
} from './harness';

const SCREENSHOTS = join(ROOT, 'docs', 'screenshots');
const GRANTED = ['http://127.0.0.1/*', 'http://localhost/*'];

let server: FixtureServer;
let proxy: BlockingProxy;
let browser: ExtensionBrowser;

async function setSettings(values: Record<string, unknown>): Promise<void> {
  await browser.worker.evaluate(async (patch) => {
    const stored = await chrome.storage.local.get('settings');
    const current = (stored.settings ?? {}) as Record<string, unknown>;
    await chrome.storage.local.set({ settings: { ...current, ...patch } });
  }, values);
}

function registeredMatches(): Promise<string[]> {
  return browser.worker.evaluate(async () => {
    const [script] = await chrome.scripting.getRegisteredContentScripts({
      ids: ['cgu-lens-auto'],
    });
    return [...(script?.matches ?? [])].sort();
  });
}

test.beforeAll(async () => {
  server = await startFixtureServer();
  proxy = await startBlockingProxy();
  browser = await launchWithExtension(proxy.port, { extensionDir: extensionGranting(GRANTED) });
  await setSettings({ autoMode: true, showBanner: true });
  await expect.poll(registeredMatches).toEqual(GRANTED);
});

test.afterAll(async () => {
  await browser.close();
  await proxy.close();
  await server.close();
});

async function open(origin: string, path: string): Promise<Page> {
  const page = await browser.context.newPage();
  await recordInteractions(page);
  await page.goto(`${origin}${path}`);
  return page;
}

/** Laisse au script automatique le temps d'agir (lecture à document_idle, puis page stable). */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  await page.waitForTimeout(3_000);
}

test('page ordinaire, sans bandeau ni document juridique : aucun pop-up', async () => {
  const page = await open(server.origin, '/html/en-go-telemetry-blog.html');
  await settle(page);
  expect(await popupInfo(page)).toBeNull();
  await page.close();
});

test('TF1+ : le pop-up s’ouvre seul, sans clic, puis plus jamais sur ce site pendant la session', async () => {
  const page = await open(server.origin, '/html/site-tf1/index.html');
  const popup = await waitForPopup(page);
  expect(popup.level).toBe('abusive');
  expect(popup.keywords.length).toBeLessThanOrEqual(3);
  await screenshotPopup(page, join(SCREENSHOTS, 'popup-auto-tf1.png'));
  // Ouverture automatique : rien n'est cliqué ni enregistré dans la page.
  expect(await interactionsOf(page)).toEqual({ clicks: [], submits: [] });
  expect(await page.evaluate(() => document.cookie)).toBe('');
  expect(await page.locator('#didomi-notice').isVisible()).toBe(true);

  // Même site : ni au rechargement, ni sur une autre page (une politique de confidentialité).
  await page.reload();
  await settle(page);
  expect(await popupInfo(page)).toBeNull();
  const other = await open(server.origin, '/html/fr-ngc-privacy.html');
  await settle(other);
  expect(await popupInfo(other)).toBeNull();
  await other.close();
  await page.close();
});

test('« Masquer les bandeaux » activé : bandeau caché dès l’ouverture, rien d’accepté', async () => {
  await setSettings({ hideBanners: true });
  const page = await open(
    server.origin.replace('127.0.0.1', 'localhost'),
    '/html/site-tf1/index.html',
  );
  await waitForPopup(page);
  await expect.poll(() => page.locator('#didomi-host').isVisible()).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('visible');
  expect(await interactionsOf(page)).toEqual({ clicks: [], submits: [] });
  expect(await page.evaluate(() => document.cookie)).toBe('');
  // Le site reste utilisable : le lien de la page répond.
  await page.locator('#watch-link').click({ timeout: 2_000 });
  expect(page.url()).toContain('#direct');
  expect((await popupInfo(page))?.text).toContain("Bandeau masqué, rien n'est accepté");
  await page.close();
  await setSettings({ hideBanners: false });
});
