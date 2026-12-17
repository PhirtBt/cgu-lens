/**
 * Mode à la demande : clic réel sur l'icône, panneau latéral ouvert, analyse locale de la page,
 * aucun accès réseau hors du site (mandataire bloquant). Seuls les documents juridiques liés,
 * sur le même site, sont relus : une requête chacun, sans cookies.
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import {
  ROOT,
  attachToSidePanel,
  clickExtensionIcon,
  openDetails,
  launchWithExtension,
  pageTargets,
  startBlockingProxy,
  startFixtureServer,
  waitForSummary,
  type BlockingProxy,
  type ExtensionBrowser,
  type FixtureServer,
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
  // Adresses absolues des fixtures (cadre de fr-iframe-host.html, script de fr-spa.html).
  await browser.context.route('**/frames/cgu', (route) =>
    route.fulfill({ path: join(ROOT, 'tests/fixtures/html/fr-ngc-cgu-frame.html') }),
  );
  await browser.context.route(`**/spa.js`, (route) =>
    route.fulfill({ path: join(ROOT, 'tests/fixtures/html/spa.js') }),
  );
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

async function open(path: string): Promise<Page> {
  const page = await browser.context.newPage();
  await page.goto(`${server.origin}${path}`);
  return page;
}

/** Requêtes reçues par le site, hors icône d'onglet (/favicon.ico, demandée par Chrome lui-même). */
function siteRequests(): string[] {
  return server.requests.filter((path) => path !== '/favicon.ico');
}

test('un clic sur l’icône ouvre le panneau et résume la politique, sans réseau', async () => {
  const page = await open('/html/fr-ngc-privacy.html');
  const requestsBefore = siteRequests().length;

  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);

  expect(summary).toMatchObject({ phase: 'result', error: null, docType: 'privacy' });
  expect(summary.ruleIds.length).toBeGreaterThan(0);
  expect(summary.quotesExact).toBe(true);
  // Aucune permission accordée par la personne sur ce site : rien à inscrire au registre.
  expect(summary.recorded).toBe(0);

  const panelUrl = `chrome-extension://${browser.extensionId}/panel.html`;
  expect((await pageTargets(browser)).some((url) => url.startsWith(panelUrl))).toBe(true);

  // Seule requête de l'extension : les CGU liées depuis la politique, sur le même site (absentes
  // du serveur de test : le document est signalé inaccessible). Aucun accès au réseau.
  expect(siteRequests().slice(requestsBefore)).toEqual(['/cgu']);
  expect(summary.docs).toEqual([
    expect.objectContaining({ origin: 'page', type: 'privacy', status: 'done' }),
    expect.objectContaining({
      origin: 'link',
      type: 'terms',
      status: 'error',
      problem: 'fetch-failed',
    }),
  ]);
  expect(proxy.attempts).toEqual([]);
  await page.close();
});

test('TF1+ : une seule vue regroupe le bandeau et les documents liés, lus d’emblée', async () => {
  const page = await open('/html/site-tf1/index.html');
  const requestsBefore = siteRequests().length;
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'site', ruleIds: [], quotesExact: null });
  expect(summary.docs).toEqual([
    expect.objectContaining({ origin: 'link', type: 'privacy', status: 'done', quotesExact: true }),
    expect.objectContaining({ origin: 'link', type: 'cookies', status: 'done', quotesExact: true }),
    expect.objectContaining({ origin: 'link', type: 'terms', status: 'done', quotesExact: true }),
  ]);
  // Verdict : un motif « abusif » cité mot pour mot (CGU sans préavis), puis les autres raisons.
  expect(summary.risk).toBe('abusive');
  expect(summary.verdict[0]).toEqual({
    id: 'unannounced-changes',
    level: 'abusive',
    evidence: true,
  });
  expect(summary.verdict.every((reason) => reason.level !== 'abusive' || reason.evidence)).toBe(
    true,
  );
  // Trois requêtes, une par document, vers le site déjà ouvert ; rien d'autre.
  expect(siteRequests().slice(requestsBefore).sort()).toEqual([
    '/html/fr-ngc-cgu-frame.html',
    '/html/fr-ngc-privacy.html',
    '/html/site-tf1/politique-cookies.html',
  ]);
  expect(proxy.attempts).toEqual([]);

  const view = await sidePanel();
  await view.waitForText('Abusif : changements sans préavis');
  for (const fragment of [
    'Bandeau de consentement',
    'Politique de confidentialité',
    'Politique cookies',
    "Conditions d'utilisation",
  ]) {
    await view.waitForText(fragment);
  }

  // Thème choisi dans les réglages : le panneau ouvert le prend aussitôt (clair, puis sombre,
  // le thème par défaut).
  const setTheme = (theme: string) =>
    browser.worker.evaluate(async (value) => {
      const stored = await chrome.storage.local.get('settings');
      const current = (stored.settings ?? {}) as Record<string, unknown>;
      await chrome.storage.local.set({ settings: { ...current, theme: value } });
    }, theme);
  const background = () => view.evaluate<string>('getComputedStyle(document.body).backgroundColor');
  await setTheme('light');
  await expect.poll(background).toBe('rgb(246, 247, 249)');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await view.screenshot(join(SCREENSHOTS, 'panneau-vue-ensemble.png'));
  await setTheme('dark');
  await expect.poll(background).toBe('rgb(7, 13, 31)');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await view.screenshot(join(SCREENSHOTS, 'panneau-vue-ensemble-sombre.png'));
  await page.close();
});

test('document lié redirigé vers un autre site : non lu, et jamais demandé à cet autre site', async () => {
  const page = await open('/html/fr-redirect-links.html');
  const visitsBefore = server.visits.length;
  const tabId = await openDetails(browser, page);
  await expect
    .poll(async () => {
      const summary = await waitForSummary(browser, tabId);
      return summary.docs.map((doc) => [doc.type, doc.status, doc.problem]);
    })
    .toEqual([
      ['privacy', 'done', null],
      ['terms', 'error', 'other-site'],
    ]);
  const visits = server.visits.slice(visitsBefore);
  // Le site d'arrivée (localhost) n'a reçu aucune requête : refus avant envoi (« same-origin »).
  expect(visits.filter((visit) => visit.host.startsWith('localhost'))).toEqual([]);
  // Le site de la page : la lecture refusée, puis la vérification qui voit la redirection.
  expect(visits.filter((visit) => visit.path.startsWith('/redirection/')).length).toBe(2);
  expect(proxy.attempts).toEqual([]);
  await page.close();
});

test('CGU en anglais : points à risque, citations exactes, passage surligné dans la page', async () => {
  const page = await open('/html/en-github-terms.html');
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'result', docType: 'terms', quotesExact: true });
  expect(summary.ruleIds).toEqual(expect.arrayContaining(['unilateral-change', 'ai-training']));

  const view = await sidePanel();
  await view.waitForText('Voir le détail');
  expect(await view.clickButton('Voir le détail')).toBe(true);
  await view.waitForText('Ce que vous acceptez sans le lire');
  await view.screenshot(join(SCREENSHOTS, 'panneau-cgu.png'));
  const quote = await view.evaluate<string>(
    "document.querySelector('#app blockquote')?.textContent?.trim() ?? ''",
  );
  expect(quote.length).toBeGreaterThan(20);

  // Menu « ⋯ » : s'ouvre depuis son bouton, du côté où il y a de la place (il reste entier dans
  // le panneau, vers le bas ou vers le haut selon la place) ; Échap le referme.
  expect(await view.clickButton('⋯')).toBe(true);
  await view.waitForSelector('#app .menu.open');
  expect(
    await view.evaluate<{
      items: string[];
      side: boolean;
      inside: boolean;
      focused: string;
    }>(`(() => {
      const menu = document.querySelector('#app .menu.open');
      const trigger = menu.parentElement.querySelector('.menu-trigger').getBoundingClientRect();
      const expected = trigger.left + trigger.width / 2 > innerWidth / 2 ? 'right' : 'left';
      const box = menu.getBoundingClientRect();
      return {
        items: [...menu.querySelectorAll('[role=menuitem]')].map((item) => item.textContent),
        side: menu.dataset.x === expected,
        inside: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
        focused: document.activeElement?.textContent ?? '',
      };
    })()`),
  ).toEqual({
    items: ['Copier la citation', 'Lien vers le passage'],
    side: true,
    inside: true,
    focused: 'Copier la citation',
  });
  await view.evaluate(
    "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))",
  );
  expect(await view.evaluate<number>("document.querySelectorAll('#app .menu.open').length")).toBe(
    0,
  );

  expect(await view.clickButton('Voir dans la page')).toBe(true);

  const highlighted = async () =>
    page.evaluate(() => {
      const highlight = CSS.highlights.get('cgu-lens-quote');
      return highlight ? [...highlight].map((range) => (range as Range).toString()) : [];
    });
  await expect.poll(highlighted).toHaveLength(1);
  const [range = ''] = await highlighted();
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  expect(squash(range)).toBe(squash(quote));
  await page.close();
});

test('article qui parle de données sans être une politique : aucun résumé inventé', async () => {
  const page = await open('/html/en-go-telemetry-blog.html');
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  // L'article renvoie vers une politique de confidentialité : le lien est proposé, rien n'est résumé.
  expect(summary).toMatchObject({ phase: 'links', ruleIds: [], quotesExact: null });
  expect(summary.links).toBeGreaterThan(0);
  // Le lien mène à un autre site : il n'est pas lu d'emblée, et le panneau le dit sans contradiction.
  const view = await sidePanel();
  await view.waitForText('Pas de document juridique sur cette page.');
  await view.waitForText('autre site, non lu');
  expect(await view.text()).not.toContain('ni dans ses liens');
  await page.close();
});

test('page de contenu sans document juridique ni lien : le dit, sans résumé', async () => {
  const page = await open('/html/consent/trustarc.html');
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'error', error: 'no-legal-document', ruleIds: [] });
  await page.close();
});

test('CGU dans un Shadow DOM : lues et résumées', async () => {
  const page = await open('/html/fr-ngc-cgu-shadow.html');
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'result', docType: 'terms', quotesExact: true });
  await page.close();
});

test('CGU dans un cadre de la même origine : lues et résumées', async () => {
  const page = await open('/html/fr-iframe-host.html');
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'result', docType: 'terms', quotesExact: true });
  await page.close();
});

test('application monopage : analyse de la page affichée après navigation interne', async () => {
  const page = await open('/html/fr-spa.html');
  await page.click('#spa-cgu-link');
  await expect.poll(() => page.url()).toBe(`${server.origin}/app/cgu`);
  // Le contenu arrive après le changement d'adresse, comme après une réponse réseau.
  await expect
    .poll(() =>
      page
        .locator('#app')
        .innerText()
        .then((text) => text.length),
    )
    .toBeGreaterThan(2000);
  const tabId = await openDetails(browser, page);
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'result', docType: 'terms', quotesExact: true });
  await page.close();
});

test('page interne de Chrome : refus expliqué, aucune analyse', async () => {
  const page = await browser.context.newPage();
  await page.goto('chrome://version/');
  // Chrome ne donne aucun accès aux pages chrome://, pas même leur adresse : l'identifiant de
  // l'onglet est celui de l'onglet actif.
  await clickExtensionIcon(browser, page).catch(() => undefined);
  const tabId = await browser.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab?.id ?? -2;
  });
  const summary = await waitForSummary(browser, tabId);
  expect(summary).toMatchObject({ phase: 'error', error: 'restricted-page', ruleIds: [] });
  await (await sidePanel()).waitForText('Chrome');
  await page.close();
});
