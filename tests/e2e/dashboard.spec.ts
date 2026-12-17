/**
 * Tableau de bord dans Chrome, avec l'extension réelle : assistant ouvert à l'installation,
 * registre (ajout à la main, recherche, export JSON conforme au schéma publié, « Tout effacer »,
 * réimport).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { validateExport } from '../../src/registry/validate';
import {
  ROOT,
  launchWithExtension,
  startBlockingProxy,
  type BlockingProxy,
  type ExtensionBrowser,
} from './harness';

const SCREENSHOTS = join(ROOT, 'docs', 'screenshots');

let proxy: BlockingProxy;
let browser: ExtensionBrowser;

test.beforeAll(async () => {
  proxy = await startBlockingProxy();
  browser = await launchWithExtension(proxy.port);
});

test.afterAll(async () => {
  await browser.close();
  await proxy.close();
});

async function dashboard(): Promise<Page> {
  const isDashboard = (page: Page) => page.url().includes('/dashboard.html');
  return (
    browser.context.pages().find(isDashboard) ??
    (await browser.context.waitForEvent('page', { predicate: isDashboard }))
  );
}

test('premier lancement : l’assistant s’ouvre de lui-même, en français', async () => {
  const page = await dashboard();
  expect(new URL(page.url()).hash).toBe('#bienvenue');
  await expect(page.locator('#bienvenue-title')).toHaveText('Premier lancement');
  await expect(page.locator('body')).toContainText('aucune télémétrie, aucun envoi');
  await page.screenshot({ path: join(SCREENSHOTS, 'assistant.png'), fullPage: true });
});

async function addEntry(page: Page, type: string, site: string, label: string): Promise<void> {
  const details = page.locator('details', { hasText: 'Ajouter une entrée à la main' });
  if ((await details.getAttribute('open')) === null) {
    await details.locator('summary').click();
  }
  await page.selectOption('#add-type', type);
  await page.fill('#add-site', site);
  await page.fill('#add-label', label);
  await page.selectOption('#add-level', '3');
  await details.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(details).toContainText('Entrée ajoutée.');
}

test('registre : ajout, recherche, export conforme au schéma, tout effacer, réimport', async () => {
  const page = await dashboard();
  await page.goto(`chrome-extension://${browser.extensionId}/dashboard.html#registre`);
  await expect(page.locator('#registre-title')).toBeVisible();

  await addEntry(page, 'oauth', 'agenda.exemple.fr', 'Connexion avec un compte');
  await addEntry(page, 'terms-acceptance', 'boutique.exemple.fr', 'CGU acceptées en magasin');
  const rows = page.locator('#registre tbody tr');
  await expect(rows).toHaveCount(2);

  await page.fill('#reg-search', 'boutique');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('boutique.exemple.fr');
  await page.fill('#reg-search', '');
  await expect(rows).toHaveCount(2);
  await page.screenshot({ path: join(SCREENSHOTS, 'registre.png'), fullPage: true });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exporter (JSON)' }).click(),
  ]);
  const path = await download.path();
  const exported: unknown = JSON.parse(readFileSync(path, 'utf8'));
  expect(validateExport(exported)).toMatchObject({ ok: true });
  const schema: unknown = JSON.parse(
    readFileSync(join(ROOT, 'schemas', 'registry-export.schema.json'), 'utf8'),
  );
  const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema as object);
  expect(validate(exported), JSON.stringify(validate.errors)).toBe(true);
  expect((exported as { entries: unknown[] }).entries).toHaveLength(2);

  // « Tout effacer » demande un appui long : un clic bref n'efface rien et affiche la consigne.
  const clearAll = page.getByRole('button', { name: /^Tout effacer/ });
  await clearAll.click();
  await expect(clearAll).toContainText('Maintenez appuyé pour confirmer');
  await expect(rows).toHaveCount(2);
  await clearAll.click({ delay: 1_500 });
  await expect(rows).toHaveCount(0);
  await expect(page.locator('#registre')).toContainText('Aucune entrée.');

  await page.setInputFiles('#import-file', path);
  await expect(page.locator('#registre')).toContainText(
    '2 entrée(s) ajoutée(s), 0 mise(s) à jour.',
  );
  await expect(rows).toHaveCount(2);
  expect(proxy.attempts).toEqual([]);
});

test('option IA : revenir aux règles locales efface la clé d’API', async () => {
  // Service distant déjà configuré, comme après le formulaire des réglages (clé factice).
  const remote = {
    format: 'chat-completions',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    model: 'mistral-small-latest',
  };
  await browser.worker.evaluate(async (config) => {
    const stored = await chrome.storage.local.get('settings');
    const current = (stored.settings ?? {}) as Record<string, unknown>;
    await chrome.storage.local.set({
      settings: {
        ...current,
        ai: { engine: 'remote', remote: { ...config, apiKey: 'cle-factice-de-test' } },
      },
    });
  }, remote);
  const page = await dashboard();
  await page.goto(`chrome-extension://${browser.extensionId}/dashboard.html#reglages`);
  await page.reload();
  await page.check('#ai-rules');
  await page.getByRole('button', { name: 'Revenir aux règles locales' }).click();
  await expect(page.locator('body')).toContainText("Clé d'API effacée.");

  const ai = await browser.worker.evaluate(async () => {
    const stored = await chrome.storage.local.get('settings');
    return (stored.settings as { ai: unknown }).ai;
  });
  expect(ai).toEqual({ engine: 'rules', remote });
  expect(proxy.attempts).toEqual([]);
});

test('apparence : thème sombre et animations réduites, interrupteurs des réglages', async () => {
  const page = await dashboard();
  await page.goto(`chrome-extension://${browser.extensionId}/dashboard.html#reglages`);
  await page.reload();
  // Les cases des réglages sont des interrupteurs (rôle « switch »), toujours cochables.
  const linked = page.getByRole('switch', { name: /Lire aussi les documents liés/ });
  await expect(linked).toBeChecked();
  expect(await page.getByRole('switch').count()).toBeGreaterThanOrEqual(5);

  await page.selectOption('#set-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
    'rgb(11, 16, 32)',
  );
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS, 'reglages-sombre.png'), fullPage: true });

  await page.selectOption('#set-motion', 'reduced');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  const duration = await page.evaluate(
    () =>
      getComputedStyle(document.querySelector('input.switch') ?? document.body).transitionDuration,
  );
  expect(Number.parseFloat(duration)).toBeLessThan(0.001);

  const stored = await browser.worker.evaluate(async () => {
    const value = await chrome.storage.local.get('settings');
    const settings = value.settings as { theme: string; motion: string };
    return { theme: settings.theme, motion: settings.motion };
  });
  expect(stored).toEqual({ theme: 'dark', motion: 'reduced' });

  await page.selectOption('#set-theme', 'system');
  await page.selectOption('#set-motion', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
  expect(proxy.attempts).toEqual([]);
});
