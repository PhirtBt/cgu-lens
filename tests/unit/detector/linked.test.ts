/**
 * Documents liés : lecture sur la même origine uniquement, puis extraction du texte d'un
 * document sans fenêtre (DOMParser), comme le fait le panneau.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { fetchLinkedDocument } from '../../../src/content/page-api';
import { readPage } from '../../../src/detector/dom';

const ORIGIN = 'https://www.tf1.fr';

function response(body: string, type: string, url: string, status = 200): Response {
  const res = new Response(body, { status, headers: { 'content-type': type } });
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lecture d’un document lié', () => {
  it('refuse un autre site sans aucune requête', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchLinkedDocument('https://groupe-tf1.fr/cgu', 1000, ORIGIN)).resolves.toEqual({
      ok: false,
      reason: 'other-site',
    });
    await expect(fetchLinkedDocument('data:text/html,x', 1000, ORIGIN)).resolves.toEqual({
      ok: false,
      reason: 'other-site',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('même origine : GET sans cookies ni référent, sans le fragment', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(response('<p>x</p>', 'text/html; charset=utf-8', `${ORIGIN}/cgu`)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const reply = await fetchLinkedDocument(`${ORIGIN}/cgu#article-3`, 1000, ORIGIN);
    expect(reply).toEqual({ ok: true, kind: 'html', html: '<p>x</p>', url: `${ORIGIN}/cgu` });
    expect(fetchMock).toHaveBeenCalledWith(`${ORIGIN}/cgu`, {
      method: 'GET',
      mode: 'same-origin',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'force-cache',
      redirect: 'follow',
    });
  });

  it('redirection vers un autre site refusée avant envoi (mode same-origin) : « autre site »', async () => {
    // Chrome fait échouer la lecture ; une seconde demande, sans suivre, voit la redirection.
    const redirect = new Response(null, { status: 302 });
    Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
    const fetchMock = vi.fn((_url: string, init: RequestInit) =>
      init.redirect === 'manual'
        ? Promise.resolve(redirect)
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchLinkedDocument(`${ORIGIN}/vers-un-autre-site`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'other-site',
    });
    expect(fetchMock.mock.calls.map(([, init]) => [init.mode, init.redirect])).toEqual([
      ['same-origin', 'follow'],
      ['same-origin', 'manual'],
    ]);
  });

  it('échec sans redirection : panne réseau', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await fetchLinkedDocument(`${ORIGIN}/hors-ligne`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'network',
    });
  });

  it('redirection vers un autre site, erreur HTTP, type inattendu, taille excessive', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(response('<p>x</p>', 'text/html', 'https://login.example.invalid/')),
    );
    expect(await fetchLinkedDocument(`${ORIGIN}/cgu-redirect`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'other-site',
    });
    vi.stubGlobal('fetch', () =>
      Promise.resolve(response('', 'text/html', `${ORIGIN}/cgu-404`, 404)),
    );
    expect(await fetchLinkedDocument(`${ORIGIN}/cgu-404`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'http',
      status: 404,
    });
    vi.stubGlobal('fetch', () =>
      Promise.resolve(response('{}', 'application/json', `${ORIGIN}/cgu-json`)),
    );
    expect(await fetchLinkedDocument(`${ORIGIN}/cgu-json`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'not-document',
    });
    vi.stubGlobal('fetch', () =>
      Promise.resolve(response('x'.repeat(50), 'text/html', `${ORIGIN}/cgu-long`)),
    );
    expect(await fetchLinkedDocument(`${ORIGIN}/cgu-long`, 10, ORIGIN)).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });

  it('une adresse n’est demandée qu’une fois par page (pop-up puis Détails)', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(response('<p>y</p>', 'text/html', `${ORIGIN}/confidentialite`)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const [first, second] = await Promise.all([
      fetchLinkedDocument(`${ORIGIN}/confidentialite`, 1000, ORIGIN),
      fetchLinkedDocument(`${ORIGIN}/confidentialite#cookies`, 1000, ORIGIN),
    ]);
    const third = await fetchLinkedDocument(`${ORIGIN}/confidentialite`, 1000, ORIGIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it('après une panne réseau, une nouvelle demande réessaie', async () => {
    // Hors ligne : la lecture et la vérification de redirection échouent ; puis le réseau revient.
    const fetchMock = vi
      .fn<() => Promise<Response>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(response('<p>z</p>', 'text/html', `${ORIGIN}/mentions`));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchLinkedDocument(`${ORIGIN}/mentions`, 1000, ORIGIN)).toEqual({
      ok: false,
      reason: 'network',
    });
    expect(await fetchLinkedDocument(`${ORIGIN}/mentions`, 1000, ORIGIN)).toMatchObject({
      ok: true,
      html: '<p>z</p>',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('un PDF lié est renvoyé en base64', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(response('%PDF-1.7', 'application/pdf', `${ORIGIN}/cgu.pdf`)),
    );
    expect(await fetchLinkedDocument(`${ORIGIN}/cgu.pdf`, 1000, ORIGIN)).toEqual({
      ok: true,
      kind: 'pdf',
      base64: btoa('%PDF-1.7'),
      url: `${ORIGIN}/cgu.pdf`,
    });
  });
});

describe('texte d’un document sans fenêtre', () => {
  it('readPage accepte l’adresse du document (DOMParser n’a pas de location)', () => {
    const { DOMParser } = new JSDOM('').window;
    const parsed = new DOMParser().parseFromString(
      '<html><head><title>CGU</title></head><body><main><h1>Conditions générales</h1><p>Article 1. Les présentes conditions s’appliquent.</p><a href="/cookies">Politique cookies</a></main></body></html>',
      'text/html',
    );
    const reading = readPage(parsed, { url: `${ORIGIN}/cgu`, shadowOpener: () => null });
    expect(reading.snapshot.url).toBe(`${ORIGIN}/cgu`);
    expect(reading.blocks.map((b) => b.text)).toContain(
      'Article 1. Les présentes conditions s’appliquent.',
    );
    expect(reading.snapshot.links).toEqual([
      { href: '/cookies', text: 'Politique cookies', context: 'body' },
    ]);
  });
});
