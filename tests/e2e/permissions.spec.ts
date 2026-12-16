/**
 * Permissions vues par Chrome :
 * - le registre ne relève que les permissions que Chrome demande à la personne ; sur un profil
 *   neuf, chacune doit donc valoir « prompt » (sinon l'inscrire ferait croire à un accord) ;
 * - les avertissements affichés à l'installation et à chaque demande facultative sont ceux que
 *   docs/PERMISSIONS.md annonce.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { QUERIED_PERMISSIONS } from '../../src/registry/grid';
import {
  DIST,
  launchWithExtension,
  startBlockingProxy,
  startFixtureServer,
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

test('aucune permission relevée n’est accordée d’office par Chrome', async () => {
  const page = await browser.context.newPage();
  await page.goto(`${server.origin}/html/fr-login.html`);
  const states = await page.evaluate(async (names) => {
    const result: Record<string, string> = {};
    for (const name of names) {
      // Certains noms manquent au type PermissionName de TypeScript.
      const status = await navigator.permissions.query({ name } as PermissionDescriptor);
      result[name] = status.state;
    }
    return result;
  }, QUERIED_PERMISSIONS);
  expect(states).toEqual(Object.fromEntries(QUERIED_PERMISSIONS.map((name) => [name, 'prompt'])));
  await page.close();
});

test('avertissements de Chrome : aucun à l’installation, ceux de PERMISSIONS.md ensuite', async () => {
  const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')) as {
    permissions: string[];
  };
  const warnings = (variant: object) =>
    browser.worker.evaluate(
      (text) => chrome.management.getPermissionWarningsByManifest(text),
      JSON.stringify({ ...manifest, ...variant }),
    );
  const withPermission = (name: string) => ({ permissions: [...manifest.permissions, name] });
  expect(await warnings({})).toEqual([]);
  expect(await warnings(withPermission('cookies'))).toEqual([]);
  expect(await warnings(withPermission('management'))).toEqual([
    'Gérer vos applications, vos extensions et vos thèmes',
  ]);
  expect(await warnings({ host_permissions: ['https://*/*', 'http://*/*'] })).toEqual([
    'Lire et modifier toutes vos données sur tous les sites Web',
  ]);
  expect(await warnings({ host_permissions: ['https://api.mistral.ai/*'] })).toEqual([
    'Lire et modifier vos données sur api.mistral.ai',
  ]);
  expect(await warnings({ host_permissions: ['http://localhost/*'] })).toEqual([
    'Lire et modifier vos données sur localhost',
  ]);
  const doc = readFileSync(join(DIST, '..', 'docs', 'PERMISSIONS.md'), 'utf8');
  for (const text of [
    'Gérer vos applications, vos extensions et vos thèmes',
    'Lire et modifier toutes vos données sur tous les sites Web',
    'Lire et modifier vos données sur api.mistral.ai',
    'Lire et modifier vos données sur localhost',
  ]) {
    expect(doc).toContain(text);
  }
});
