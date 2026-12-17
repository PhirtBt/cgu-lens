/**
 * Essais sur des sites réels, hors CI : vraie connexion, extension construite (dist/), aucun
 * compte. Chaque adresse est visitée une seule fois ; le test ne clique jamais dans la page et
 * n'envoie aucun formulaire. Parcours d'une personne : clic sur l'icône, pop-up (verdict, teinte,
 * mots-clés, capture), puis « Détails » › « Explications et citations » (panneau latéral, capture).
 * Il note les requêtes de la page après le clic (avec celles lancées par l'extension : documents
 * liés du même site, sans cookies) et les connexions ouvertes par Chrome.
 *
 * Seule action de plus, quand le pop-up la propose (bandeau affiché) : « Minimum » dans le pop-up
 * (refus du non-essentiel), puis « Annuler ». Le test relève les clics que l'extension a faits
 * dans la page et vérifie qu'aucun n'accepte quoi que ce soit.
 *
 * Textes réels lus sur github.com : CGU et politiques de services connus, archivées telles que
 * publiées par Open Terms Archive (le texte est celui du service ; la page est celle de GitHub).
 *
 * Lancement : npm run build && npm run test:real
 * Résultats : docs/sites-reels/resultats.json, une capture du pop-up et une du panneau par site.
 * Le texte complet du panneau (citations comprises) reste dans test-results/, hors du dépôt.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  waitForPopup,
  waitForSummary,
  waitForVerdict,
  type ExtensionBrowser,
  type Interactions,
  type PanelSummary,
  type PopupInfo,
  type SidePanel,
} from '../e2e/harness';
import { startForwardingProxy, type ForwardingProxy } from './forwarding-proxy';

/** Libellés français de l'extension (ceux que voit la personne). */
const fr = JSON.parse(
  readFileSync(join(ROOT, 'src', '_locales', 'fr', 'messages.json'), 'utf8'),
) as Record<string, { message: string }>;

function label(key: string): string {
  const entry = fr[key];
  if (!entry) throw new Error(`Libellé absent : ${key}`);
  return entry.message;
}

interface Site {
  id: string;
  name: string;
  url: string;
  language: 'fr' | 'en';
  /** bandeau, ordinaire (ni bandeau ni document), cgu, politique ou pdf. */
  kind: 'bandeau' | 'ordinaire' | 'cgu' | 'politique' | 'pdf';
  scenario: string;
  expected: string;
  pdf?: boolean;
}

/** Texte réel archivé par Open Terms Archive, affiché par GitHub. */
function archived(repo: string, service: string, document: string): string {
  return `https://github.com/OpenTermsArchive/${repo}/blob/main/${encodeURIComponent(service)}/${encodeURIComponent(document)}.md`;
}

const SITES: readonly Site[] = [
  {
    id: 'ubuntu-cookies',
    name: 'Ubuntu Server, documentation (ubuntu.com)',
    url: 'https://ubuntu.com/server/docs/',
    language: 'en',
    kind: 'bandeau',
    scenario: 'Page de documentation avec bandeau de consentement aux cookies',
    expected:
      'Bandeau signalé ; le niveau dépend de la place du refus (même niveau que « tout accepter » ou non)',
  },
  {
    id: 'bitbucket-produit',
    name: 'Bitbucket, page produit (bitbucket.org)',
    url: 'https://bitbucket.org/product',
    language: 'en',
    kind: 'bandeau',
    scenario: 'Page produit qui charge un outil de consentement (OneTrust)',
    expected: 'Bandeau traité s’il est affiché, sinon pas d’alerte inventée',
  },
  {
    id: 'pypi-accueil',
    name: 'PyPI, page d’accueil (pypi.org)',
    url: 'https://pypi.org/',
    language: 'en',
    kind: 'ordinaire',
    scenario: 'Page d’accueil sans bandeau',
    expected: 'Pas d’alerte : verdict neutre en une ligne',
  },
  {
    id: 'pubdev-accueil',
    name: 'pub.dev, page d’accueil',
    url: 'https://pub.dev/',
    language: 'en',
    kind: 'ordinaire',
    scenario: 'Page d’accueil qui renvoie vers ses documents juridiques',
    expected: 'Pas d’alerte inventée ; documents liés proposés dans les Détails',
  },
  {
    id: 'rubygems-cgu',
    name: 'RubyGems.org, Terms of Service',
    url: 'https://rubygems.org/policies/terms-of-service',
    language: 'en',
    kind: 'cgu',
    scenario: 'Conditions d’utilisation en anglais sur le site lui-même',
    expected: 'CGU reconnues ; niveau selon les clauses citées ; citations exactes',
  },
  {
    id: 'hex-confidentialite',
    name: 'Hex.pm, Privacy Policy',
    url: 'https://hex.pm/policies/privacy',
    language: 'en',
    kind: 'politique',
    scenario: 'Politique de confidentialité en anglais sur le site lui-même',
    expected: 'Politique reconnue ; niveau selon les clauses citées ; citations exactes',
  },
  {
    id: 'ban-cgu-texte',
    name: 'Base Adresse Nationale, CGU (fichier sur raw.githubusercontent.com)',
    url: 'https://raw.githubusercontent.com/BaseAdresseNationale/adresse.data.gouv.fr/a8ce76a2ab4e6302d3c59c3937861b91fd3328cb/public/markdown/cgu.md',
    language: 'fr',
    kind: 'cgu',
    scenario: 'CGU d’un service public français, en texte brut',
    expected: 'CGU reconnues ; pas d’alerte sans clause problématique citée',
  },
  {
    id: 'canonical-nda-pdf',
    name: 'Canonical, accord de confidentialité (PDF sur assets.ubuntu.com)',
    url: 'https://assets.ubuntu.com/v1/1ade15ae-canonical-nda.pdf',
    language: 'en',
    kind: 'pdf',
    scenario: 'Contrat en PDF ouvert dans la visionneuse de Chrome',
    expected: 'Panneau ouvert directement, PDF lu, citations exactes',
    pdf: true,
  },
  {
    id: 'github-cgu',
    name: 'GitHub, Terms of Service (dépôt github/site-policy)',
    url: 'https://github.com/github/site-policy/blob/main/Policies/github-terms/github-terms-of-service.md',
    language: 'en',
    kind: 'cgu',
    scenario: 'CGU d’une grande plateforme, publiées par elle-même sur github.com',
    expected: 'CGU reconnues ; niveau selon les clauses citées',
  },
  {
    id: 'ota-doctolib-cgu',
    name: 'Doctolib, CGU (France, archive Open Terms Archive)',
    url: archived('france-versions', 'Doctolib', 'Terms of Service'),
    language: 'fr',
    kind: 'cgu',
    scenario: 'CGU françaises d’un service de santé, texte réel',
    expected: 'CGU reconnues en français ; niveau selon les clauses citées',
  },
  {
    id: 'ota-doctolib-confidentialite',
    name: 'Doctolib, politique de confidentialité (France, archive Open Terms Archive)',
    url: archived('france-versions', 'Doctolib', 'Privacy Policy'),
    language: 'fr',
    kind: 'politique',
    scenario: 'Politique de confidentialité française (données de santé), texte réel',
    expected: 'Politique reconnue ; niveau selon les clauses citées',
  },
  {
    id: 'ota-deezer-cgu',
    name: 'Deezer, CGU (France, archive Open Terms Archive)',
    url: archived('france-versions', 'Deezer', 'Terms of Service'),
    language: 'fr',
    kind: 'cgu',
    scenario: 'CGU françaises d’un service d’abonnement, texte réel',
    expected: 'CGU reconnues en français ; niveau selon les clauses citées',
  },
  {
    id: 'ota-temu-us-cgu',
    name: 'Temu, Terms of Use (États-Unis, archive Open Terms Archive)',
    url: archived('vlopses-us-versions', 'Temu', 'Terms of Service'),
    language: 'en',
    kind: 'cgu',
    scenario:
      'CGU américaines d’une place de marché (arbitrage, renonciation aux actions collectives)',
    expected: 'Abusif seulement si une clause l’est et qu’elle est citée',
  },
  {
    id: 'ota-x-us-cgu',
    name: 'X, Terms of Service (États-Unis, archive Open Terms Archive)',
    url: archived('vlopses-us-versions', 'X', 'Terms of Service'),
    language: 'en',
    kind: 'cgu',
    scenario: 'CGU américaines d’un réseau social (licence sur les contenus, recours)',
    expected: 'Abusif seulement si une clause l’est et qu’elle est citée',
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

/** Résultats d'un passage précédent : un passage partiel (`-g`) ne remplace que ses sites. */
function previousResults(): { id: string }[] {
  try {
    const stored: unknown = JSON.parse(readFileSync(join(OUT, 'resultats.json'), 'utf8'));
    const sites = (stored as { sites?: unknown }).sites;
    return Array.isArray(sites) ? (sites as { id: string }[]) : [];
  } catch {
    return [];
  }
}

test.afterAll(async () => {
  const version = browser.context.browser()?.version() ?? '?';
  const fresh = new Map(results.map((result) => [(result as { id: string }).id, result]));
  const merged = SITES.flatMap((site) => {
    const result = fresh.get(site.id) ?? previousResults().find((old) => old.id === site.id);
    return result ? [result] : [];
  });
  writeFileSync(
    join(OUT, 'resultats.json'),
    `${JSON.stringify({ chrome: version, sites: merged }, null, 2)}\n`,
  );
  await panel?.detach();
  await browser.close();
  await proxy.close();
});

interface ObservedRequest {
  id: string;
  at: number;
  url: string;
  byExtension: boolean;
  /** Cookies réellement envoyés avec la requête (noms seulement). */
  cookies: string[];
}

/** Requêtes de la page vues par Chrome, avec l'origine du script qui les a lancées. */
async function watchRequests(page: Page, extensionId: string): Promise<ObservedRequest[]> {
  const requests: ObservedRequest[] = [];
  const sent = new Map<string, string[]>();
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (event) => {
    const frames = event.initiator.stack?.callFrames ?? [];
    requests.push({
      id: event.requestId,
      at: Date.now(),
      url: event.request.url,
      byExtension: frames.some((frame) =>
        frame.url.startsWith(`chrome-extension://${extensionId}/`),
      ),
      get cookies() {
        return sent.get(event.requestId) ?? [];
      },
    });
  });
  cdp.on('Network.requestWillBeSentExtraInfo', (event) => {
    const names = event.associatedCookies
      .filter((entry) => entry.blockedReasons.length === 0)
      .map((entry) => entry.cookie.name);
    sent.set(event.requestId, [...(sent.get(event.requestId) ?? []), ...names]);
  });
  return requests;
}

/** Libellés qui accepteraient quelque chose : jamais cliqués par « Minimum ». */
const ACCEPTING = /accept|agree|allow all|autoriser|j'accepte|consent to all|got it|ok\b/i;

/** Textes du pop-up après « Minimum » : le refus est terminé (réussi ou non). */
const MINIMUM_RESULTS = [
  label('popDone'),
  label('popStillOpen'),
  label('popNeedsUser'),
  label('popCookieWall'),
  label('popNoBanner'),
];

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

/** Pop-up (sauf PDF) puis panneau des Détails, comme une personne. */
async function popupThenDetails(
  page: Page,
  site: Site,
): Promise<{ tabId: number; popup: PopupInfo | null; verdict: Record<string, unknown> | null }> {
  const tabId = await clickExtensionIcon(browser, page);
  if (site.pdf) return { tabId, popup: null, verdict: null };
  const popup = await waitForPopup(page, 60_000, browser);
  await screenshotPopup(page, join(OUT, `${site.id}-popup.png`));
  const verdict = await waitForVerdict(browser, tabId, 30_000);
  await clickInPopup(page, label('popDetails'));
  await clickInPopup(page, label('popMenuExplain'));
  return { tabId, popup, verdict };
}

/** « Minimum » dans le pop-up (rouvert par l'icône), puis « Annuler » s'il est proposé. */
async function minimumInPopup(page: Page, site: Site, requests: ObservedRequest[]) {
  await clickExtensionIcon(browser, page);
  await waitForPopup(page, 60_000, browser);
  const minimumAt = Date.now();
  await clickInPopup(page, label('minButton'));
  await expect
    .poll(
      async () => {
        const text = (await popupInfo(page))?.text ?? '';
        return MINIMUM_RESULTS.some((result) => text.includes(result));
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await page.waitForTimeout(SETTLE_MS);
  await screenshotPopup(page, join(OUT, `${site.id}-popup-minimum.png`));
  const after = await popupInfo(page);
  const interactions = await interactionsOf(page).catch(() => null);
  const clicks = interactions?.clicks ?? [];
  const submits = interactions?.submits ?? [];
  expect
    .soft(
      clicks.filter((click) => ACCEPTING.test(click.text)),
      'aucun clic qui accepte',
    )
    .toEqual([]);
  expect.soft(submits, 'aucun envoi de formulaire').toEqual([]);
  const result = {
    popupText: after?.text ?? null,
    clicksInPage: clicks,
    submitsInPage: submits,
    urlUnchanged: page.url() === site.url || page.url() === `${site.url}/`,
    consentElementsInPage: await consentElements(page),
    scrollLocked: await page
      .evaluate(() =>
        [document.documentElement, document.body].some(
          (element) => getComputedStyle(element).overflow === 'hidden',
        ),
      )
      .catch(() => null),
    pageRequests: requests.filter((request) => request.at >= minimumAt).length,
  };
  let undo: object | null = null;
  if (after?.text.includes(label('popUndo'))) {
    const reloaded = page.waitForEvent('load', { timeout: 30_000 }).then(
      () => true,
      () => false,
    );
    await clickInPopup(page, label('popUndo'));
    const didReload = await reloaded;
    await page.waitForTimeout(SETTLE_MS);
    undo = { reloaded: didReload, consentElementsInPage: await consentElements(page) };
  }
  return { ...result, undo };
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
    const { tabId, popup, verdict } = await popupThenDetails(page, site);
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

    // « Minimum », seulement si le pop-up le propose (bandeau affiché).
    const offered = popup?.text.includes(label('popMinimumHint')) ?? false;
    const minimum = offered ? await minimumInPopup(page, site, requests) : null;

    results.push({
      ...site,
      visitedAt,
      httpStatus,
      finalUrl: page.url(),
      title,
      consentElementsInPage,
      pageRequestsBeforeClick: requests.filter((request) => request.at < clickAt).length,
      popup: popup && {
        level: popup.level,
        title: popup.title,
        keywords: popup.keywords,
        compact: popup.compact,
      },
      verdict,
      summary,
      panelText,
      pageRequestsAfterClick: afterClick.map((request) => request.url),
      extensionRequests: byExtension.map((request) => request.url),
      extensionCookiesSent: byExtension.flatMap((request) => request.cookies),
      tunnelsAfterClick,
      clicksInPage: interactions?.clicks ?? null,
      submitsInPage: interactions?.submits ?? null,
      minimum,
    });

    // Invariants vérifiés sur chaque site.
    expect.soft(interactions?.clicks ?? [], 'aucun clic dans la page').toEqual([]);
    expect.soft(interactions?.submits ?? [], 'aucun envoi de formulaire').toEqual([]);
    if (summary.phase === 'result') expect.soft(summary.quotesExact).toBe(true);
    // « Abusif » n'est jamais affiché sans citation exacte à l'appui.
    expect
      .soft(summary.verdict.filter((reason) => reason.level === 'abusive' && !reason.evidence))
      .toEqual([]);
    // Pop-up et Détails donnent le même niveau.
    if (popup) expect.soft(popup.level).toBe(summary.risk);
    // Requêtes de l'extension : la relecture d'un PDF à sa propre adresse, ou au plus 3 documents
    // liés du même site, sans cookies.
    const origin = new URL(site.url).origin;
    expect
      .soft(
        byExtension.filter((request) =>
          site.pdf ? request.url !== site.url : new URL(request.url).origin !== origin,
        ),
        'requêtes de l’extension hors du site ouvert',
      )
      .toEqual([]);
    expect.soft(byExtension.length).toBeLessThanOrEqual(site.pdf ? 1 : 3);
    expect
      .soft(
        byExtension.flatMap((request) => request.cookies),
        'cookies envoyés par l’extension',
      )
      .toEqual([]);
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
