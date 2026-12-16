/**
 * Le registre ne relève que les permissions que Chrome demande à la personne. Sur un profil neuf,
 * chacune doit donc valoir « prompt » : si Chrome en accordait une d'office, l'inscrire ferait
 * croire à une autorisation donnée.
 */
import { expect, test } from '@playwright/test';
import { QUERIED_PERMISSIONS } from '../../src/registry/grid';
import {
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
