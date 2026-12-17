/**
 * Lecture d'un document lié (politique, CGU) depuis la page : même origine que la page
 * uniquement, sans cookies ni référent. Partagée par le panneau (Détails) et le pop-up : chaque
 * adresse n'est demandée qu'une fois par page affichée (le pop-up puis les Détails réutilisent
 * la même réponse).
 */
import type { DocFetch } from './types';

function base64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

const HTML_TYPES = /^(?:text\/html|application\/xhtml\+xml)\b/i;
const PDF_TYPE = /^application\/pdf\b/i;

/** Réponses déjà obtenues sur cette page, par adresse et taille maximale. */
const seen = new Map<string, Promise<DocFetch>>();

/** Lecture d'un document lié, même origine que la page, sans cookies ni référent. */
export function fetchLinkedDocument(
  url: string,
  maxBytes: number,
  pageOrigin: string = location.origin,
): Promise<DocFetch> {
  let target: URL;
  try {
    target = new URL(url, pageOrigin);
  } catch {
    return Promise.resolve({ ok: false, reason: 'other-site' });
  }
  if (target.origin !== pageOrigin || !/^https?:$/.test(target.protocol)) {
    return Promise.resolve({ ok: false, reason: 'other-site' });
  }
  target.hash = '';
  const key = `${target.href} ${String(maxBytes)}`;
  const known = seen.get(key);
  if (known) return known;
  const pending = request(target, maxBytes, pageOrigin).then((reply) => {
    // Panne réseau passagère : une nouvelle demande pourra réessayer.
    if (!reply.ok && reply.reason === 'network') seen.delete(key);
    return reply;
  });
  seen.set(key, pending);
  return pending;
}

/**
 * Mode « same-origin » : une redirection vers un autre site fait échouer la lecture avant toute
 * requête vers cet autre site (règle du Fetch Standard, vérifiée à chaque étape de redirection).
 */
const REQUEST: RequestInit = {
  method: 'GET',
  mode: 'same-origin',
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  cache: 'force-cache',
};

async function request(target: URL, maxBytes: number, pageOrigin: string): Promise<DocFetch> {
  let response: Response;
  try {
    response = await fetch(target.href, { ...REQUEST, redirect: 'follow' });
  } catch {
    return { ok: false, reason: (await redirects(target)) ? 'other-site' : 'network' };
  }
  // Par sécurité : une adresse finale sur un autre site n'est jamais lue.
  if (response.url && new URL(response.url).origin !== pageOrigin) {
    return { ok: false, reason: 'other-site' };
  }
  if (!response.ok) return { ok: false, reason: 'http', status: response.status };
  const length = Number(response.headers.get('content-length') ?? '0');
  if (length > maxBytes) return { ok: false, reason: 'too-large' };
  const type = response.headers.get('content-type') ?? '';
  const finalUrl = response.url || target.href;
  if (PDF_TYPE.test(type)) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > maxBytes) return { ok: false, reason: 'too-large' };
    return { ok: true, kind: 'pdf', base64: base64(bytes), url: finalUrl };
  }
  if (!HTML_TYPES.test(type)) return { ok: false, reason: 'not-document' };
  const html = await response.text();
  if (html.length > maxBytes) return { ok: false, reason: 'too-large' };
  return { ok: true, kind: 'html', html, url: finalUrl };
}

/**
 * Après un échec : l'adresse répond-elle par une redirection ? Elle n'est pas suivie ; l'échec
 * venait alors d'une redirection vers un autre site, et non d'une panne réseau.
 */
async function redirects(target: URL): Promise<boolean> {
  try {
    const probe = await fetch(target.href, { ...REQUEST, redirect: 'manual' });
    return probe.type === 'opaqueredirect';
  } catch {
    return false;
  }
}
