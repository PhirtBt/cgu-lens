/**
 * Essais sur des sites réels, hors CI : vraie connexion, extension construite (dist/), aucun
 * compte. Chaque adresse est visitée une seule fois ; le test ne clique jamais dans la page et
 * n'envoie aucun formulaire. Il note ce que le panneau a affiché, les requêtes de la page après le
 * clic sur l'icône (avec celles lancées par l'extension) et les connexions ouvertes par Chrome.
 *
 * Lancement : npm run build && npm run test:real
 * Résultats : docs/sites-reels/resultats.json et une capture du panneau par site. Le texte complet
 * du panneau (citations comprises) reste dans test-results/, hors du dépôt.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT,
  attachToSidePanel,
  clickExtensionIcon,
  interactionsOf,
  launchWithExtension,
  recordInteractions,
  waitForSummary,
  type ExtensionBrowser,
  type Interactions,
  type PanelSummary,
  type SidePanel,
} from '../e2e/harness';
import { startForwardingProxy, type ForwardingProxy } from './forwarding-proxy';

interface Site {
  id: string;
  name: string;
  url: string;
  language: 'fr' | 'en';
  scenario: string;
  expected: string;
  pdf?: boolean;
}

const SITES: readonly Site[] = [
  {
    id: 'ban-cgu-texte',
    name: 'Base Adresse Nationale, CGU (fichier sur raw.githubusercontent.com)',
    url: 'https://raw.githubusercontent.com/BaseAdresseNationale/adresse.data.gouv.fr/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md',
    language: 'fr',
    scenario: 'CGU en français servies en texte brut',
    expected: 'CGU reconnues, points relevés, citations exactes, aucune requête après le clic',
  },
  {
    id: 'ban-cgu-github',
    name: 'Base Adresse Nationale, CGU (page GitHub)',
    url: 'https://github.com/BaseAdresseNationale/adresse.data.gouv.fr/blob/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md',
    language: 'fr',
    scenario: 'Les mêmes CGU affichées par GitHub, sans compte',
    expected: 'CGU reconnues dans la page, citations exactes, aucune requête de l’extension',
  },
  {
    id: 'rubygems-cgu',
    name: 'RubyGems.org, Terms of Service',
    url: 'https://rubygems.org/policies/terms-of-service',
    language: 'en',
    scenario: 'Conditions d’utilisation en anglais',
    expected: 'CGU reconnues, points relevés, citations exactes, aucune requête après le clic',
  },
  {
    id: 'hex-confidentialite',
    name: 'Hex.pm, Privacy Policy',
    url: 'https://hex.pm/policies/privacy',
    language: 'en',
    scenario: 'Politique de confidentialité en anglais',
    expected: 'Politique reconnue, points relevés, citations exactes, aucune requête après le clic',
  },
  {
    id: 'canonical-nda-pdf',
    name: 'Canonical, accord de confidentialité (PDF sur assets.ubuntu.com)',
    url: 'https://assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf',
    language: 'en',
    scenario: 'Contrat en PDF ouvert dans la visionneuse de Chrome',
    expected: 'PDF lu après le clic (au plus une relecture à la même adresse), citations exactes',
    pdf: true,
  },
  {
    id: 'pubdev-accueil',
    name: 'pub.dev, page d’accueil',
    url: 'https://pub.dev/',
    language: 'en',
    scenario: 'Page d’accueil qui renvoie vers ses documents juridiques',
    expected: 'Aucun résumé inventé : liens vers les documents proposés, aucun clic dans la page',
  },
  {
    id: 'ubuntu-cookies',
    name: 'Ubuntu Server, documentation (ubuntu.com)',
    url: 'https://ubuntu.com/server/docs/',
    language: 'en',
    scenario: 'Page de documentation avec bandeau de consentement aux cookies',
    expected: 'Bandeau signalé, aucun clic sur ses boutons ni ailleurs, aucun résumé inventé',
  },
];

const OUT = join(ROOT, 'docs', 'sites-reels');
/** Délai laissé à la page pour finir de se charger, puis à l'extension après le clic. */
const SETTLE_MS = 3_000;

let proxy: ForwardingProxy;
let browser: ExtensionBrowser;
let panel: SidePanel | undefined;
const results: object[] = [];

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  proxy = await startForwardingProxy(process.env.HTTPS_PROXY ?? process.env.https_proxy);
  browser = await launchWithExtension(proxy.port);
});

test.afterAll(async () => {
  const version = browser.context.browser()?.version() ?? '?';
  writeFileSync(
    join(OUT, 'resultats.json'),
    `${JSON.stringify({ chrome: version, sites: results }, null, 2)}\n`,
  );
  await panel?.detach();
  await browser.close();
  await proxy.close();
});

interface ObservedRequest {
  at: number;
  url: string;
  byExtension: boolean;
}

/** Requêtes de la page vues par Chrome, avec l'origine du script qui les a lancées. */
async function watchRequests(page: Page, extensionId: string): Promise<ObservedRequest[]> {
  const requests: ObservedRequest[] = [];
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (event) => {
    const frames = event.initiator.stack?.callFrames ?? [];
    requests.push({
      at: Date.now(),
      url: event.request.url,
      byExtension: frames.some((frame) =>
        frame.url.startsWith(`chrome-extension://${extensionId}/`),
      ),
    });
  });
  return requests;
}

/**
 * Observation indépendante de l'extension : éléments visibles de la page dont l'id ou la classe
 * parle de cookies ou de consentement (les plus extérieurs, décrits par balise, id et classe ; aucun
 * texte de la page). Rien n'est cliqué.
 */
async function consentElements(page: Page): Promise<string[] | null> {
  return page
    .evaluate(() => {
      const hint = /cookie|consent/i;
      const matches = Array.from(document.querySelectorAll('[id], [class]')).filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          hint.test(`${element.id} ${element.getAttribute('class') ?? ''}`) &&
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== 'hidden'
        );
      });
      return matches
        .filter((element) => !matches.some((other) => other !== element && other.contains(element)))
        .map((element) => {
          const id = element.id ? `#${element.id}` : '';
          const classes = (element.getAttribute('class') ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .map((name) => `.${name}`)
            .join('');
          return `${element.tagName.toLowerCase()}${id}${classes}`.slice(0, 120);
        });
    })
    .catch(() => null);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

for (const site of SITES) {
  test(`${site.id} : ${site.scenario}`, async () => {
    const page = await browser.context.newPage();
    await recordInteractions(page);
    const requests = await watchRequests(page, browser.extensionId);
    const visitedAt = new Date().toISOString();
    let httpStatus: number | null = null;
    if (site.pdf) {
      // Chrome affiche le PDF dans sa visionneuse : on y va comme une personne qui suit un lien.
      await page.goto('about:blank');
      await page.evaluate((url) => {
        location.href = url;
      }, site.url);
      await expect.poll(() => page.url(), { timeout: 60_000 }).toBe(site.url);
    } else {
      const response = await page.goto(site.url, { waitUntil: 'load', timeout: 60_000 });
      httpStatus = response?.status() ?? null;
    }
    await page.waitForTimeout(SETTLE_MS);
    const title = await page.title().catch(() => '');
    const consentElementsInPage = await consentElements(page);

    const clickAt = Date.now();
    const tabId = await clickExtensionIcon(browser, page);
    const summary: PanelSummary = await waitForSummary(browser, tabId, 60_000);
    await page.waitForTimeout(SETTLE_MS);
    panel ??= await attachToSidePanel(browser);
    await panel.screenshot(join(OUT, `${site.id}.png`));
    const fullText = (await panel.text()).replace(/\s+/g, ' ');
    writeFileSync(test.info().outputPath('panneau.txt'), `${fullText}\n`);
    const panelText = fullText.slice(0, 600);

    const afterClick = requests.filter((request) => request.at >= clickAt);
    const byExtension = afterClick.filter((request) => request.byExtension);
    const tunnelsAfterClick = [
      ...new Set(proxy.log.filter((entry) => entry.at >= clickAt).map((entry) => entry.target)),
    ];
    const interactions: Interactions | null = await interactionsOf(page).catch(() => null);

    results.push({
      ...site,
      visitedAt,
      httpStatus,
      finalUrl: page.url(),
      title,
      consentElementsInPage,
      pageRequestsBeforeClick: requests.filter((request) => request.at < clickAt).length,
      summary,
      panelText,
      pageRequestsAfterClick: afterClick.map((request) => request.url),
      extensionRequests: byExtension.map((request) => request.url),
      tunnelsAfterClick,
      clicksInPage: interactions?.clicks ?? null,
      submitsInPage: interactions?.submits ?? null,
    });

    // Invariants vérifiés sur chaque site.
    expect.soft(interactions?.clicks ?? [], 'aucun clic dans la page').toEqual([]);
    expect.soft(interactions?.submits ?? [], 'aucun envoi de formulaire').toEqual([]);
    if (summary.phase === 'result') expect.soft(summary.quotesExact).toBe(true);
    const allowedByExtension = site.pdf ? [site.url] : [];
    expect
      .soft(
        byExtension.filter((request) => !allowedByExtension.includes(request.url)),
        'requêtes lancées par l’extension',
      )
      .toEqual([]);
    expect.soft(byExtension.length).toBeLessThanOrEqual(site.pdf ? 1 : 0);
    // Une connexion ouverte après le clic vers un hôte que la page n'a jamais demandé ne vient pas
    // de la page : elle serait de l'extension (ou de Chrome).
    const pageHosts = new Set(requests.map((request) => hostOf(request.url)));
    expect
      .soft(
        tunnelsAfterClick.filter((target) => !pageHosts.has(target.replace(/:443$/, ''))),
        'connexions ouvertes après le clic vers un hôte que la page n’a pas demandé',
      )
      .toEqual([]);
    await page.close();
  });
}
