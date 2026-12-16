/**
 * Script de contenu du mode automatique (enregistré seulement si la personne l'a activé et a
 * accordé l'accès aux sites). Il détecte les documents juridiques et les bandeaux de
 * consentement, applique les choix protecteurs, affiche une bannière discrète et relève
 * passivement les acceptations de CGU et les connexions via un compte. Aucun appel réseau.
 */
import { labelOf } from '../consent/consent';
import { cmpForFrameUrl } from '../consent/cmp';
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
import { t } from '../shared/i18n';
import { loadSettings } from '../shared/settings';
import { installPageApi } from './page-api';
import { hideBanner, showBanner, updateBannerText } from './page-ui';

const api = installPageApi();
const isTop = window.top === window;

function send(message: unknown): Promise<unknown> {
  return chrome.runtime.sendMessage(message).catch(() => undefined);
}

function record(observations: (Observation | null)[]): void {
  const list = observations.filter((o): o is Observation => o !== null);
  if (list.length > 0) void send({ type: 'record', observations: list });
}

let bannerShown = false;
let consentApplied = false;

async function runTop(): Promise<void> {
  const settings = await loadSettings(chrome.storage.local);
  if (!settings.autoMode) return;
  const reading = api.read();
  const consent = api.scanConsent();
  const consentFound = consent.toggles.length > 0;
  void send({
    type: 'detected',
    verdict: reading.detection.verdict,
    docType: reading.detection.docType,
    consent: consentFound,
  });
  let unchecked = 0;
  if (consentFound && settings.protectiveConsent && !consentApplied) {
    consentApplied = true;
    const view = await api.applyDefaults();
    unchecked = view.changes.filter((change) => !change.undone).length;
  }
  const show = reading.detection.verdict === 'legal-document' || unchecked > 0;
  if (settings.showBanner && show && !bannerShown) {
    bannerShown = true;
    showBanner(
      document,
      {
        title: t('bannerTitle'),
        text: unchecked > 0 ? t('bannerConsent', unchecked) : t('bannerText'),
        open: t('bannerOpen'),
        hide: t('bannerHide'),
        disclaimer: t('disclaimer'),
      },
      () => {
        void send({ type: 'open-panel' }).then((reply) => {
          const opened =
            typeof reply === 'object' &&
            reply !== null &&
            'opened' in reply &&
            reply.opened === true;
          if (opened) hideBanner();
          else updateBannerText(t('bannerOpenHint'));
        });
      },
    );
  }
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

async function runFrame(): Promise<void> {
  // Cadre d'un outil de consentement (souvent sur un autre domaine) : choix protecteurs.
  if (!cmpForFrameUrl(location.href) || consentApplied) return;
  const settings = await loadSettings(chrome.storage.local);
  if (!settings.autoMode || !settings.protectiveConsent) return;
  if (api.scanConsent().toggles.length === 0) return;
  consentApplied = true;
  await api.applyDefaults();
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
  if (!isTop) {
    void runFrame();
    return;
  }
  // Page d'autorisation d'un fournisseur (Google, Microsoft…) : connexion probable.
  const request = detectOAuthRequest(location.href, document.referrer);
  if (request) {
    void loadSettings(chrome.storage.local).then((settings) => {
      if (settings.recordRegistry) record([oauthObservation(request, new Date().toISOString())]);
    });
  }
  void runTop();
  observePage(window, {
    onStable: (reason) => {
      if (reason === 'navigation') {
        bannerShown = false;
        consentApplied = false;
        hideBanner();
      }
      void runTop();
    },
  });
}

start();
