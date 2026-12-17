import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { analyzeDocument } from '../../../src/analyzer/analyze';
import { buildDocument } from '../../../src/analyzer/text';
import {
  classifyDocument,
  classifyText,
  classifyUrl,
  detectLegalDocument,
  legalDensity,
  scoreLinks,
} from '../../../src/detector/detect';
import { extractBlocks, readPage } from '../../../src/detector/dom';
import { observePage } from '../../../src/detector/observe';

const HTML_DIR = join(import.meta.dirname, '..', '..', 'fixtures', 'html');

function load(file: string, url: string): JSDOM {
  return new JSDOM(readFileSync(join(HTML_DIR, file), 'utf8'), { url, pretendToBeVisual: true });
}

/** jsdom ne gère pas le Shadow DOM déclaratif : on l'attache comme le ferait Chrome. */
function attachDeclarativeShadow(dom: JSDOM, mode: ShadowRootMode): ShadowRoot {
  const doc = dom.window.document;
  const host = doc.querySelector('cgu-viewer');
  const template = host?.querySelector('template');
  if (!host || !template) throw new Error('fixture invalide');
  const root = host.attachShadow({ mode });
  root.append(template.content.cloneNode(true));
  template.remove();
  return root;
}

describe('classification', () => {
  it('reconnaît le type de document par le texte', () => {
    expect(classifyText('Conditions générales de vente')).toBe('sales');
    // Documents sans page web (PDF) : titre, puis intitulé, puis adresse ; jamais le corps.
    expect(classifyDocument('Conditions générales d’utilisation', '', '')).toBe('terms');
    expect(
      classifyDocument('', 'Politique de confidentialité\nNous collectons…', 'file:///x.pdf'),
    ).toBe('privacy');
    expect(classifyDocument('', 'Document', 'https://exemple.invalid/legal/cgv.pdf')).toBe('sales');
    expect(classifyDocument('Rapport annuel', 'Bilan', 'https://exemple.invalid/r.pdf')).toBe(
      'unknown',
    );
    expect(classifyText('Conditions générales d’utilisation')).toBe('terms');
    expect(classifyText('Politique de confidentialité')).toBe('privacy');
    expect(classifyText('Gestion des cookies')).toBe('cookies');
    expect(classifyText('Mentions légales')).toBe('legal-notice');
    expect(classifyText('Terms of Service')).toBe('terms');
    expect(classifyText('Privacy Policy')).toBe('privacy');
    expect(classifyText('Nos actualités')).toBeNull();
  });

  it('reconnaît le type de document par l’URL', () => {
    expect(classifyUrl('https://exemple.invalid/cgu')).toBe('terms');
    expect(classifyUrl('https://exemple.invalid/legal/terms-of-service')).toBe('terms');
    expect(classifyUrl('https://exemple.invalid/fr/politique-de-confidentialite')).toBe('privacy');
    expect(classifyUrl('https://exemple.invalid/cgv.html')).toBe('sales');
    expect(classifyUrl('https://exemple.invalid/mentions-legales')).toBe('legal-notice');
    expect(classifyUrl('https://exemple.invalid/blog/2024/telemetry')).toBeNull();
    expect(classifyUrl('https://exemple.invalid/customers')).toBeNull();
  });

  it('classe, dédoublonne et ordonne les liens', () => {
    const links = scoreLinks(
      [
        { href: '/cgu', text: 'CGU', context: 'footer' },
        { href: '/cgu', text: 'conditions générales', context: 'checkbox' },
        { href: 'mailto:juridique@exemple.invalid', text: 'CGU', context: 'footer' },
        { href: '/blog', text: 'Blog', context: 'footer' },
        { href: '/privacy', text: 'privacy', context: 'body' },
        { href: 'https://autre.invalid/terms', text: 'Terms', context: 'footer' },
      ],
      'https://exemple.invalid/inscription',
    );
    expect(links.map((l) => [l.href, l.context, l.sameOrigin])).toEqual([
      ['https://exemple.invalid/cgu', 'checkbox', true],
      ['https://autre.invalid/terms', 'footer', false],
      ['https://exemple.invalid/privacy', 'body', true],
    ]);
  });

  it('mesure une densité juridique élevée sur des CGU et faible sur un article', () => {
    const terms = readFileSync(join(HTML_DIR, '..', 'texts', 'fr-club1-cgu.txt'), 'utf8');
    expect(legalDensity(terms)).toBeGreaterThan(15);
    const blog = load('en-go-telemetry-blog.html', 'https://go.exemple.invalid/blog/gotelemetry');
    expect(legalDensity(blog.window.document.body.textContent)).toBeLessThan(3);
  });
});

describe('pages juridiques (positifs)', () => {
  it('page HTML de CGU en anglais', () => {
    const dom = load(
      'en-github-terms.html',
      'https://docs.exemple.invalid/en/site-policy/github-terms/github-terms-of-service',
    );
    const { snapshot, blocks } = readPage(dom.window.document);
    const result = detectLegalDocument(snapshot);
    expect(result.verdict).toBe('legal-document');
    expect(result.docType).toBe('terms');
    expect(result.inModal).toBe(false);
    // Navigation et pied de page exclus du texte analysé.
    expect(blocks.some((b) => b.text === 'Docs Site policy')).toBe(false);
    expect(blocks.some((b) => b.text.startsWith('Thank you for using GitHub!'))).toBe(true);
    expect(blocks.find((b) => b.text === 'A. Definitions')?.isHeading).toBe(true);
  });

  it('politique de confidentialité en français', () => {
    const dom = load('fr-ngc-privacy.html', 'https://exemple.invalid/vie-privee');
    const result = detectLegalDocument(readPage(dom.window.document).snapshot);
    expect(result.verdict).toBe('legal-document');
    expect(result.docType).toBe('privacy');
  });

  it('CGU affichées dans une fenêtre modale', () => {
    const dom = load('fr-club1-modal.html', 'https://exemple.invalid/inscription');
    const { snapshot, blocks } = readPage(dom.window.document);
    const result = detectLegalDocument(snapshot);
    expect(result.verdict).toBe('legal-document');
    expect(result.inModal).toBe(true);
    expect(result.docType).toBe('terms');
    // Seul le contenu de la modale est lu, pas le formulaire d'inscription.
    expect(blocks.some((b) => b.text.includes('Adresse e-mail'))).toBe(false);
    expect(result.links.find((l) => l.href === 'https://exemple.invalid/cgu')?.context).toBe(
      'checkbox',
    );
  });

  it('CGU dans un Shadow DOM ouvert', () => {
    const dom = load('fr-ngc-cgu-shadow.html', 'https://exemple.invalid/a-propos');
    attachDeclarativeShadow(dom, 'open');
    const result = detectLegalDocument(readPage(dom.window.document).snapshot);
    expect(result.verdict).toBe('legal-document');
    // Sans parcours du Shadow DOM, le texte serait invisible pour le détecteur.
    const blind = readPage(dom.window.document, { shadowOpener: () => null });
    expect(detectLegalDocument(blind.snapshot).verdict).not.toBe('legal-document');
  });

  it('CGU dans un Shadow DOM fermé (chrome.dom.openOrClosedShadowRoot)', () => {
    const dom = load('fr-ngc-cgu-shadow.html', 'https://exemple.invalid/a-propos');
    const root = attachDeclarativeShadow(dom, 'closed');
    const host = dom.window.document.querySelector('cgu-viewer');
    expect(host?.shadowRoot).toBeNull();
    const opener = (element: Element) => (element === host ? root : element.shadowRoot);
    const result = detectLegalDocument(
      readPage(dom.window.document, { shadowOpener: opener }).snapshot,
    );
    expect(result.verdict).toBe('legal-document');
  });

  it('document affiché dans un cadre (iframe) : détecté dans le cadre, pas dans la page hôte', () => {
    const frame = load('fr-ngc-cgu-frame.html', 'https://exemple.invalid/frames/cgu');
    const { blocks } = readPage(frame.window.document, { frameId: 3 });
    expect(detectLegalDocument(readPage(frame.window.document).snapshot).verdict).toBe(
      'legal-document',
    );
    expect(blocks.every((b) => b.frameId === 3)).toBe(true);
    const host = load('fr-iframe-host.html', 'https://exemple.invalid/simulateur');
    expect(detectLegalDocument(readPage(host.window.document).snapshot).verdict).toBe('none');
  });

  it('application monopage : la navigation sans rechargement relance la détection', async () => {
    const dom = load('fr-spa.html', 'https://exemple.invalid/app');
    const win = dom.window;
    const before = detectLegalDocument(readPage(win.document).snapshot);
    expect(before.verdict).toBe('links-to-legal');

    const reasons: string[] = [];
    const stable = new Promise<void>((resolve) => {
      const stop = observePage(win as unknown as Window, {
        quietMs: 30,
        maxWaitMs: 500,
        onStable: (reason) => {
          reasons.push(reason);
          stop();
          resolve();
        },
      });
    });
    win.history.pushState({}, '', '/app/cgu');
    const template = win.document.getElementById('cgu-template') as HTMLTemplateElement;
    win.document.getElementById('app')?.replaceChildren(template.content.cloneNode(true));
    await stable;

    expect(reasons).toEqual(['navigation']);
    const after = detectLegalDocument(readPage(win.document).snapshot);
    expect(after.verdict).toBe('legal-document');
  });

  it('les modifications de l’interface de l’extension ne relancent pas la détection', async () => {
    const dom = load('fr-ngc-privacy.html', 'https://exemple.invalid/vie-privee');
    const win = dom.window;
    let calls = 0;
    const stop = observePage(win as unknown as Window, {
      quietMs: 20,
      maxWaitMs: 200,
      onStable: () => {
        calls++;
      },
    });
    const host = win.document.createElement('div');
    host.id = 'cgu-lens-root';
    win.document.body.append(host);
    host.append(win.document.createTextNode('bandeau'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(calls).toBe(1); // l'ajout de l'hôte lui-même compte, pas ses changements internes
    host.append(win.document.createTextNode(' mis à jour'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    stop();
    expect(calls).toBe(1);
  });
});

describe('pages qui ne sont pas des documents juridiques (négatifs)', () => {
  it('article de blog sur la collecte de données', () => {
    const dom = load('en-go-telemetry-blog.html', 'https://go.exemple.invalid/blog/gotelemetry');
    const result = detectLegalDocument(readPage(dom.window.document).snapshot);
    expect(result.verdict).toBe('links-to-legal');
    expect(result.links.every((l) => l.context === 'footer')).toBe(true);
  });

  it('article de blog dont le titre et l’URL parlent de « terms »', () => {
    const dom = load(
      'en-go-telemetry-blog.html',
      'https://go.exemple.invalid/blog/updating-our-terms-of-service',
    );
    const doc = dom.window.document;
    doc.title = 'Updating our Terms of Service';
    const h1 = doc.querySelector('h1');
    if (h1) h1.textContent = 'Updating our Terms of Service';
    const result = detectLegalDocument(readPage(doc).snapshot);
    expect(result.verdict).not.toBe('legal-document');
  });

  it('page de connexion', () => {
    const dom = load('fr-login.html', 'https://exemple.invalid/connexion');
    const result = detectLegalDocument(readPage(dom.window.document).snapshot);
    expect(result.verdict).toBe('links-to-legal');
    expect(result.signals.some((s) => s.name === 'formulaire-connexion')).toBe(true);
    expect(result.links.map((l) => l.type)).toEqual(
      expect.arrayContaining(['terms', 'privacy', 'legal-notice']),
    );
  });

  it('bandeau cookies seul sur une page de contenu', () => {
    const dom = load('fr-cookie-banner.html', 'https://exemple.invalid/diffuser');
    const result = detectLegalDocument(readPage(dom.window.document).snapshot);
    expect(result.verdict).toBe('links-to-legal');
    expect(result.links.find((l) => l.href.endsWith('/politique-cookies'))?.context).toBe('banner');
  });
});

describe('du DOM à l’analyse', () => {
  it('les citations sont des sous-chaînes exactes du texte lu dans la page', () => {
    const dom = load(
      'en-github-terms.html',
      'https://docs.exemple.invalid/en/site-policy/github-terms/github-terms-of-service',
    );
    const { blocks } = readPage(dom.window.document);
    const doc = buildDocument(blocks, {
      url: dom.window.location.href,
      title: 'GitHub',
      kind: 'html',
    });
    const result = analyzeDocument(doc);
    expect(result.ok).toBe(true);
    expect(result.findings.length).toBeGreaterThan(10);
    const pageText = (dom.window.document.querySelector('main')?.textContent ?? '').replace(
      /\s+/g,
      ' ',
    );
    for (const finding of result.findings) {
      expect(doc.text.slice(finding.start, finding.end)).toBe(finding.quote);
      expect(pageText.includes(finding.quote)).toBe(true);
    }
  });

  it('découpe un texte brut (<pre>) en paragraphes, titres Markdown et éléments de liste', () => {
    const dom = new JSDOM(
      '<body><pre>## Article 7 - Responsabilité\n\nL’éditeur ne saurait être tenu pour responsable.\nSuite du même paragraphe.\n\n### Article 8 - Loi applicable ###\nLe droit français s’applique.\n- premier point\n- second point\n<span hidden>caché</span></pre></body>',
      { url: 'https://exemple.invalid/cgu.md' },
    );
    const blocks = extractBlocks(dom.window.document.body);
    expect(blocks.map((b) => b.text)).toEqual([
      'Article 7 - Responsabilité',
      'L’éditeur ne saurait être tenu pour responsable. Suite du même paragraphe.',
      'Article 8 - Loi applicable',
      'Le droit français s’applique.',
      '- premier point',
      '- second point',
    ]);
    expect(blocks.filter((b) => b.isHeading === true).map((b) => b.text)).toEqual([
      'Article 7 - Responsabilité',
      'Article 8 - Loi applicable',
    ]);
    expect(blocks[3]?.heading).toBe('Article 8 - Loi applicable');
  });

  it('ignore les éléments masqués et le contenu non textuel', () => {
    const dom = new JSDOM(
      '<main><p>Visible.</p><p hidden>Caché.</p><p style="display:none">Masqué.</p><script>var x;</script><details><summary>Plus</summary><p>Replié mais lisible.</p></details></main>',
      { url: 'https://exemple.invalid/' },
    );
    const main = dom.window.document.querySelector('main');
    if (!main) throw new Error('main manquant');
    expect(extractBlocks(main).map((b) => b.text)).toEqual([
      'Visible.',
      'Plus',
      'Replié mais lisible.',
    ]);
  });
});
