/**
 * Script de contenu du mode automatique (enregistré seulement si la personne l'a activé et a
 * accordé l'accès aux sites). Il détecte les documents juridiques et les bandeaux de
 * consentement, ouvre le pop-up une fois par site (sans rien modifier dans la page : « Minimum »
 * n'agit que sur clic) et relève passivement les acceptations de CGU et les connexions via un
 * compte. Seule requête : les documents liés du même site, lus par le pop-up sans cookies.
 */
import { labelOf } from '../consent/consent';
import { classifyPurpose } from '../consent/labels';
import { observePage } from '../detector/observe';
import {
  permissionObservations,
  oauthObservation,
  signInClickObservation,
  termsAcceptanceObservation,
} from '../registry/collect';
import { detectOAuthRequest, signInProvider } from '../registry/providers';
import type { Observation } from '../registry/registry';
import { isOwnUi } from '../shared/dom';
import { loadSettings } from '../shared/settings';
import { installPageApi } from './page-api';

const api = installPageApi();
const isTop = window.top === window;

function send(message: unknown): Promise<unknown> {
  return chrome.runtime.sendMessage(message).catch(() => undefined);
}

function record(observations: (Observation | null)[]): void {
  const list = observations.filter((o): o is Observation => o !== null);
  if (list.length > 0) void send({ type: 'record', observations: list });
}

async function runTop(): Promise<void> {
  const settings = await loadSettings(chrome.storage.local);
  if (!settings.autoMode) return;
  const reading = api.read();
  const consent = api.scanConsent();
  void send({
    type: 'detected',
    verdict: reading.detection.verdict,
    docType: reading.detection.docType,
    consent: consent.toggles.length > 0 || consent.buttons.length > 0,
  });
  // Pop-up : seulement si un bandeau ou un document juridique est là, une fois par site.
  if (settings.showBanner) await api.showPopup('auto');
  if (settings.recordRegistry) {
    const at = new Date().toISOString();
    const granted = await api.grantedPermissions();
    record([
      ...permissionObservations(
        location.origin,
        granted.map((name) => ({ name, state: 'granted' as const })),
        at,
      ),
    ]);
  }
}

function watchUserActions(): void {
  // Case des CGU cochée par la personne elle-même (événement de confiance uniquement).
  document.addEventListener(
    'change',
    (event) => {
      const target = event.target;
      if (!event.isTrusted || !(target instanceof HTMLInputElement) || target.type !== 'checkbox')
        return;
      if (!target.checked || isOwnUi(target)) return;
      if (classifyPurpose(labelOf(target), 'form') !== 'terms-acceptance') return;
      const link = target.closest('label')?.querySelector('a[href]') ?? null;
      void loadSettings(chrome.storage.local).then((settings) => {
        if (!settings.recordRegistry) return;
        record([
          termsAcceptanceObservation(
            location.href,
            link?.getAttribute('href')
              ? new URL(link.getAttribute('href') ?? '', location.href).href
              : null,
            new Date().toISOString(),
          ),
        ]);
      });
    },
    true,
  );
  // Clic sur « Se connecter avec… » : connexion via un compte probable.
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const control = event.target.closest('a, button, [role="button"]');
      if (!control || isOwnUi(control)) return;
      const label = (control.getAttribute('aria-label') ?? control.textContent)
        .trim()
        .slice(0, 200);
      const provider = signInProvider(label);
      if (!provider) return;
      void loadSettings(chrome.storage.local).then((settings) => {
        if (settings.recordRegistry)
          record([signInClickObservation(location.href, provider, new Date().toISOString())]);
      });
    },
    true,
  );
}

function start(): void {
  watchUserActions();
  // Dans un cadre (bandeau hébergé ailleurs), l'interface installée suffit : « Minimum » y est
  // appelé par le service worker, sur clic dans le pop-up.
  if (!isTop) return;
  // Page d'autorisation d'un fournisseur (Google, Microsoft…) : connexion probable.
  const request = detectOAuthRequest(location.href, document.referrer);
  if (request) {
    void loadSettings(chrome.storage.local).then((settings) => {
      if (settings.recordRegistry) record([oauthObservation(request, new Date().toISOString())]);
    });
  }
  void runTop();
  observePage(window, {
    onStable: () => {
      void runTop();
    },
  });
}

start();
