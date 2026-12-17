/**
 * « Masquer le bandeau » sans rien accepter, et détection fiable d'un bandeau encore affiché.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanConsent } from '../../../src/consent/consent';
import { BannerHider } from '../../../src/consent/hide';
import { applyMinimum, bannerShown } from '../../../src/consent/minimum';
import { openFixture, openHtml, recordInteractions, type FixturePage } from './page';

const SITE_TF1 = join(import.meta.dirname, '..', '..', 'fixtures', 'html', 'site-tf1');

function openTf1(): FixturePage {
  const page = openHtml(readFileSync(join(SITE_TF1, 'index.html'), 'utf8'), 'https://www.tf1.fr/');
  page.dom.window.eval(readFileSync(join(SITE_TF1, 'didomi-mock.js'), 'utf8'));
  return page;
}

describe('bandeau encore affiché ?', () => {
  it('Didomi laisse son hôte vide après le refus : le bandeau compte comme fermé', async () => {
    const page = openTf1();
    expect(bannerShown(page.doc, { shadowOpener: page.shadowOpener })).toBe(true);
    const report = await applyMinimum(page.doc, {
      shadowOpener: page.shadowOpener,
      closeTimeout: 300,
    });
    expect(page.doc.getElementById('didomi-host')).not.toBeNull();
    expect(report.closed).toBe(true);
    expect(bannerShown(page.doc, { shadowOpener: page.shadowOpener })).toBe(false);
  });

  it('un bouton flottant « Paramètres des cookies » laissé après le choix n’est pas un bandeau', () => {
    const page = openHtml(
      `<main><p>Article.</p></main>
       <div id="onetrust-consent-sdk"><button id="ot-sdk-btn-floating">Paramètres des cookies</button></div>`,
      'https://www.exemple.invalid/',
    );
    expect(scanConsent(page.doc).containers).toEqual([]);
    expect(bannerShown(page.doc)).toBe(false);
  });

  it('un bandeau rendu transparent (en train de disparaître) ne compte plus', () => {
    const page = openTf1();
    page.doc.getElementById('didomi-host')?.setAttribute('style', 'opacity: 0');
    expect(bannerShown(page.doc, { shadowOpener: page.shadowOpener })).toBe(false);
  });
});

describe('Masquer le bandeau', () => {
  it('TF1+ : masque le bandeau et rend le défilement, sans aucun clic ni enregistrement', () => {
    const page = openTf1();
    const recorder = recordInteractions(page);
    const hider = new BannerHider();
    const report = hider.hide(page.doc, { shadowOpener: page.shadowOpener });
    expect(report.hidden).toBeGreaterThan(0);
    expect(report.unlocked).toBe(true);
    const view = page.dom.window;
    expect(view.getComputedStyle(page.doc.getElementById('didomi-host') as Element).display).toBe(
      'none',
    );
    expect(view.getComputedStyle(page.doc.body).overflow).toBe('visible');
    expect(bannerShown(page.doc, { shadowOpener: page.shadowOpener })).toBe(false);
    // Rien n'est cliqué, rien n'est enregistré, la page garde ses classes.
    expect(recorder.clicked()).toEqual([]);
    expect(recorder.submitted).toEqual([]);
    expect(page.doc.cookie).toBe('');
    expect(view.localStorage.length).toBe(0);
    expect((view as unknown as { __tf1Choice?: string }).__tf1Choice).toBeUndefined();
    expect(page.doc.body.classList.contains('didomi-popup-open')).toBe(true);
  });

  it('« Réafficher » rétablit exactement les styles d’origine', () => {
    const page = openTf1();
    const host = page.doc.getElementById('didomi-host');
    if (!host) throw new Error('hôte Didomi absent');
    host.style.setProperty('color', 'red');
    const before = { host: host.getAttribute('style'), body: page.doc.body.getAttribute('style') };
    const hider = new BannerHider();
    hider.hide(page.doc, { shadowOpener: page.shadowOpener });
    expect(hider.active()).toBe(true);
    hider.show();
    expect(hider.active()).toBe(false);
    expect({ host: host.getAttribute('style'), body: page.doc.body.getAttribute('style') }).toEqual(
      before,
    );
    expect(bannerShown(page.doc, { shadowOpener: page.shadowOpener })).toBe(true);
  });

  it('aucune bannière : rien n’est touché', () => {
    const page = openFixture('../fr-cookie-banner.html', 'https://www.exemple.invalid/');
    const hider = new BannerHider();
    hider.hide(page.doc, { shadowOpener: page.shadowOpener });
    hider.show();
    const empty = openHtml('<main><p>Rien.</p></main>', 'https://www.exemple.invalid/');
    const report = new BannerHider().hide(empty.doc);
    expect(report).toEqual({ hidden: 0, unlocked: false });
    expect(empty.doc.body.getAttribute('style')).toBeNull();
  });
});
