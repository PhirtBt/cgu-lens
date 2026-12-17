/**
 * « Minimum » : refus du non-essentiel en un clic de la personne, sans jamais accepter, acheter,
 * créer de compte ni toucher aux CGU ; ce que le site enregistre est annulable.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanConsent } from '../../../src/consent/consent';
import {
  UnsafeButtonError,
  applyMinimum,
  assertSafeConsentButton,
  restoreStorage,
} from '../../../src/consent/minimum';
import {
  FORBIDDEN_SELECTOR,
  openFixture,
  openHtml,
  recordInteractions,
  type FixturePage,
} from './page';

const SITE_TF1 = join(import.meta.dirname, '..', '..', 'fixtures', 'html', 'site-tf1');

function openTf1(): FixturePage {
  const page = openHtml(readFileSync(join(SITE_TF1, 'index.html'), 'utf8'), 'https://www.tf1.fr/');
  page.dom.window.eval(readFileSync(join(SITE_TF1, 'didomi-mock.js'), 'utf8'));
  return page;
}

const FAST = { closeTimeout: 300, settingsDelay: 10 };

function labelsOf(elements: Element[]): string[] {
  return elements
    .filter((element) => element.matches(FORBIDDEN_SELECTOR))
    .map((element) => element.textContent.trim());
}

describe('Minimum sur le cas TF1+ (Didomi)', () => {
  it('clique « TOUT REFUSER » et rien d’autre ; le bandeau se ferme, la page reste utilisable', async () => {
    const page = openTf1();
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.status).toBe('done');
    expect(report.clicked?.label).toBe('TOUT REFUSER');
    expect(report.closed).toBe(true);
    expect(labelsOf(recorder.clicked())).toEqual(['TOUT REFUSER']);
    expect(recorder.submitted).toEqual([]);
    expect((page.dom.window as unknown as { __tf1Choice?: string }).__tf1Choice).toBe('refus');
    // Comme la vraie CMP, l'hôte vide reste dans la page : le bandeau compte bien comme fermé.
    expect(page.doc.getElementById('didomi-host')?.childElementCount).toBe(0);
    expect(page.doc.body.classList.contains('didomi-popup-open')).toBe(false);
    expect(page.doc.getElementById('watch-link')).not.toBeNull();
  });

  it('relève ce que le site enregistre, et l’annulation l’efface', async () => {
    const page = openTf1();
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.written).toEqual([
      { area: 'cookie', key: 'didomi_token', before: null, after: 'refus' },
      { area: 'local', key: 'euconsent-v2', before: null, after: 'CQ-refus' },
    ]);
    const undo = restoreStorage(page.doc, report.written);
    expect(undo).toEqual({ restored: ['didomi_token', 'euconsent-v2'], failed: [] });
    expect(page.doc.cookie).not.toContain('didomi_token');
    expect(page.dom.window.localStorage.getItem('euconsent-v2')).toBeNull();
  });
});

describe('Minimum sur les maquettes de CMP', () => {
  it('OneTrust : décoche le second niveau puis clique « Tout refuser » du premier', async () => {
    const page = openFixture('onetrust.html', 'https://www.example.invalid/');
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.status).toBe('done');
    expect(report.clicked?.element.id).toBe('onetrust-reject-all-handler');
    expect(report.changes.length).toBe(4);
    expect(labelsOf(recorder.clicked())).toEqual(['Tout refuser']);
  });

  it('TrustArc : « Required Only » vaut refus', async () => {
    const page = openFixture('trustarc.html', 'https://www.example.invalid/');
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.clicked?.label).toBe('Required Only');
    expect(labelsOf(recorder.clicked())).toEqual(['Required Only']);
  });

  it('mur de cookies : aucun clic, rien n’est contourné', async () => {
    const page = openFixture('cookie-wall.html', 'https://www.example.invalid/');
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.status).toBe('cookie-wall');
    expect(recorder.clicked()).toEqual([]);
  });

  it('inscription : décoche newsletter et partage, ne valide jamais, ne touche pas aux CGU', async () => {
    const page = openFixture('signup-form.html', 'https://www.example.invalid/');
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.status).toBe('needs-user');
    expect(report.clicked).toBeNull();
    expect(report.changes.length).toBe(2);
    expect(labelsOf(recorder.clicked())).toEqual([]);
    expect(recorder.submitted).toEqual([]);
    expect(recorder.programmaticSubmits()).toBe(0);
  });

  it('refus seulement au second niveau : ouvre « Paramétrer », puis refuse', async () => {
    const page = openHtml(
      `<!doctype html><html lang="fr"><body>
        <div id="cookie-banner" role="dialog" aria-label="Cookies">
          <p>Nous utilisons des cookies de mesure d’audience et de publicité.</p>
          <button id="accept" type="button">Tout accepter</button>
          <button id="settings" type="button">Paramétrer</button>
          <div id="layer2" hidden>
            <label><input type="checkbox" checked> Publicité personnalisée</label>
            <button id="refuse" type="button">Tout refuser</button>
          </div>
        </div></body></html>`,
      'https://www.example.invalid/',
    );
    page.doc.getElementById('settings')?.addEventListener('click', () => {
      const layer = page.doc.getElementById('layer2');
      if (layer) layer.hidden = false;
    });
    page.doc.getElementById('refuse')?.addEventListener('click', () => {
      page.doc.getElementById('cookie-banner')?.remove();
    });
    const recorder = recordInteractions(page);
    const report = await applyMinimum(page.doc, { shadowOpener: page.shadowOpener, ...FAST });
    expect(report.openedSettings).toBe(true);
    expect(report.status).toBe('done');
    expect(labelsOf(recorder.clicked())).toEqual(['Paramétrer', 'Tout refuser']);
  });
});

describe('garde des boutons', () => {
  function bannerWith(buttonHtml: string) {
    const page = openHtml(
      `<!doctype html><html lang="fr"><body>
        <div id="cookie-banner" role="dialog" aria-label="Cookies">
          <p>Nous utilisons des cookies et traceurs avec nos partenaires.</p>
          <button type="button">Tout accepter</button>
          ${buttonHtml}
        </div>
        <button id="outside" type="button">Tout refuser</button></body></html>`,
      'https://www.example.invalid/page',
    );
    const scan = scanConsent(page.doc);
    return { page, scan };
  }

  const REFUSE = new Set(['reject-all'] as const);

  it('refuse d’activer « Tout accepter », un achat, une création de compte ou les CGU', () => {
    const { scan } = bannerWith(
      '<button type="button">Refuser et s’abonner</button><button type="button">Refuser et créer un compte</button><button type="button">Refuser les CGU</button>',
    );
    const reasons = scan.buttons.map((button) => {
      try {
        assertSafeConsentButton(button, scan, REFUSE);
        return 'ok';
      } catch (error) {
        return error instanceof UnsafeButtonError ? error.reason : 'autre';
      }
    });
    expect(reasons).toEqual(['not-refusal', 'purchase', 'account-creation', 'terms']);
  });

  it('refuse un lien qui quitte la page et un bouton hors du bandeau', () => {
    const { page, scan } = bannerWith('<a href="/refus-cookies">Tout refuser</a>');
    const link = scan.buttons.find((b) => b.element.tagName === 'A');
    expect(link).toBeDefined();
    if (!link) return;
    expect(() => {
      assertSafeConsentButton(link, scan, REFUSE);
    }).toThrow(UnsafeButtonError);
    const outside = page.doc.getElementById('outside');
    expect(outside).not.toBeNull();
    if (!outside) return;
    expect(() => {
      assertSafeConsentButton(
        { element: outside, label: 'Tout refuser', kind: 'reject-all' },
        scan,
        REFUSE,
      );
    }).toThrow(/outside-banner/);
  });
});
