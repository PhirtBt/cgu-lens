/**
 * Script de contenu : lecture de la page, détection, choix de consentement protecteurs et mise
 * en évidence des citations. Installé une seule fois par frame dans le monde isolé de
 * l'extension ; le panneau l'appelle par chrome.scripting.executeScript.
 *
 * Il ne clique jamais sur un bouton de validation, un lien, une case des CGU ni un bouton
 * d'envoi : seules les cases de finalités non essentielles sont modifiées (voir consent.ts).
 */
import {
  applyProtectiveDefaults,
  scanConsent,
  undoAll,
  undoChange,
  type ConsentChange,
  type ConsentScan,
} from '../consent/consent';
import { cmpForFrameUrl } from '../consent/cmp';
import { BannerHider, type HideReport } from '../consent/hide';
import { applyMinimum, bannerShown, restoreStorage, type StorageChange } from '../consent/minimum';
import { purposeTitle } from '../consent/labels';
import { extractBlocks, readPage } from '../detector/dom';
import { classifyUrl, detectLegalDocument } from '../detector/detect';
import { QUERIED_PERMISSIONS } from '../registry/grid';
import { defaultShadowOpener } from '../shared/dom';
import { t } from '../shared/i18n';
import { clearQuote, showQuote } from './highlight';
import { markChanged, markValidate, unmark } from './markers';
import { fetchLinkedDocument } from './fetch-doc';
import { hideValidateNote, showValidateNote } from './page-ui';
import { closePopup, openPopup, type PopupTrigger } from './popup-controller';
import {
  PAGE_API_VERSION,
  pageApiOf,
  type ApplyView,
  type ConsentView,
  type DocFetch,
  type ForeignFrame,
  type FrameReading,
  type MinimumUndoView,
  type MinimumView,
  type PageApi,
  type SelfFetch,
} from './types';

const opener = defaultShadowOpener();
const toggleIds = new Map<Element, number>();
let nextToggleId = 1;
const changes: ConsentChange[] = [];
let validateElement: Element | null = null;
let lastScan: ConsentScan | null = null;
/** Ce que le site a enregistré après le dernier « Minimum » (pour l'annulation). */
let minimumWritten: StorageChange[] = [];
/** Bandeau masqué à l'affichage (« Masquer le bandeau »), sans rien accepter. */
const hider = new BannerHider();
let rehide: MutationObserver | null = null;

/** Tant que le bandeau est masqué, un bandeau réinséré par le site est masqué à son tour. */
function watchRehide(): void {
  if (rehide || typeof MutationObserver === 'undefined') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  rehide = new MutationObserver(() => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (hider.active() && bannerShown(document, { shadowOpener: opener })) {
        hider.hide(document, { shadowOpener: opener });
      }
    }, 400);
  });
  rehide.observe(document.documentElement, { childList: true, subtree: true });
}

function stopRehide(): void {
  rehide?.disconnect();
  rehide = null;
}

function toggleId(element: Element): number {
  let id = toggleIds.get(element);
  if (id === undefined) {
    id = nextToggleId++;
    toggleIds.set(element, id);
  }
  return id;
}

/** Taille maximale du texte d'un bandeau renvoyé au panneau. */
const MAX_BANNER_CHARS = 12_000;

/** Paragraphes visibles des bandeaux, sans les libellés des boutons, sans doublon. */
function bannerParagraphs(scan: ConsentScan): string[] {
  const paragraphs: string[] = [];
  let total = 0;
  for (const container of scan.containers) {
    for (const block of extractBlocks(container.element, { shadowOpener: opener })) {
      const text = block.text.replace(/\s+/g, ' ').trim();
      if (text.length < 2 || paragraphs.includes(text)) continue;
      if (total + text.length > MAX_BANNER_CHARS) return paragraphs;
      paragraphs.push(text);
      total += text.length;
    }
  }
  return paragraphs;
}

function consentView(scan: ConsentScan): ConsentView {
  return {
    cmp: scan.cmp?.name ?? null,
    paragraphs: bannerParagraphs(scan),
    tcf: scan.tcf,
    toggles: scan.toggles.map((toggle) => ({
      id: toggleId(toggle.element),
      label: toggle.label,
      title: purposeTitle(toggle.label),
      kind: toggle.kind,
      checked: toggle.checked,
      disabled: toggle.disabled,
      context: toggle.context,
    })),
    buttons: scan.buttons.map((button) => ({ label: button.label, kind: button.kind })),
    asymmetries: scan.asymmetries,
    cookieWall: scan.cookieWall,
  };
}

function applyView(validateLabel: string | null): ApplyView {
  const scan = lastScan ?? scanConsent(document, { shadowOpener: opener });
  return {
    consent: consentView(scan),
    changes: changes.map((change) => ({
      id: change.id,
      label: change.label,
      title: purposeTitle(change.label),
      kind: change.kind,
      from: change.from,
      to: change.to,
      undone: change.undone,
    })),
    failed: [],
    validateLabel,
  };
}

function clearValidateMark(): void {
  if (validateElement) unmark(validateElement);
  validateElement = null;
  hideValidateNote();
}

/** Cadres d'un autre site pertinents (bandeau de consentement ou document juridique). */
function foreignFrames(): ForeignFrame[] {
  const frames: ForeignFrame[] = [];
  for (const frame of document.querySelectorAll('iframe[src]')) {
    let url: URL;
    try {
      url = new URL(frame.getAttribute('src') ?? '', location.href);
    } catch {
      continue;
    }
    if (url.origin === location.origin || !url.protocol.startsWith('http')) continue;
    const cmp = cmpForFrameUrl(url.href)?.name ?? null;
    const legal = classifyUrl(url.href) !== null;
    if ((cmp !== null || legal) && !frames.some((f) => f.origin === url.origin)) {
      frames.push({ origin: url.origin, cmp, legal });
    }
  }
  return frames;
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function createPageApi(): PageApi {
  return {
    version: PAGE_API_VERSION,

    read(): FrameReading {
      const reading = readPage(document, { shadowOpener: opener });
      return {
        url: location.href,
        title: document.title,
        lang: document.documentElement.lang,
        contentType: document.contentType,
        isTop: window.top === window,
        detection: detectLegalDocument(reading.snapshot),
        blocks: reading.blocks,
        foreignFrames: foreignFrames(),
      };
    },

    scanConsent(): ConsentView {
      lastScan = scanConsent(document, { shadowOpener: opener });
      return consentView(lastScan);
    },

    async applyDefaults(): Promise<ApplyView> {
      const scan = scanConsent(document, { shadowOpener: opener });
      lastScan = scan;
      const report = await applyProtectiveDefaults(scan);
      for (const change of report.changes) {
        changes.push(change);
        markChanged(change.element);
      }
      const validate = report.validateButton;
      if (validate && (report.changes.length > 0 || changes.some((c) => !c.undone))) {
        clearValidateMark();
        validateElement = validate.element;
        markValidate(validate.element);
        showValidateNote(document, t('noteTitle'), t('noteText', validate.label), t('close'));
      }
      lastScan = scanConsent(document, { shadowOpener: opener });
      const view = applyView(validate?.label ?? null);
      view.failed = report.failed.map((failure) => ({
        label: purposeTitle(failure.toggle.label),
        reason: failure.reason,
      }));
      return view;
    },

    async undo(changeId: number): Promise<ApplyView> {
      const change = changes.find((c) => c.id === changeId);
      if (change && !change.undone && (await undoChange(change))) unmark(change.element);
      if (changes.every((c) => c.undone)) clearValidateMark();
      lastScan = scanConsent(document, { shadowOpener: opener });
      return applyView(null);
    },

    async undoAll(): Promise<ApplyView> {
      await undoAll(changes);
      for (const change of changes) if (change.undone) unmark(change.element);
      clearValidateMark();
      lastScan = scanConsent(document, { shadowOpener: opener });
      return applyView(null);
    },

    highlight(quote: string): boolean {
      return showQuote(document, quote, opener);
    },

    clearHighlight(): void {
      clearQuote(document);
    },

    async grantedPermissions(): Promise<string[]> {
      const granted: string[] = [];
      for (const name of QUERIED_PERMISSIONS) {
        try {
          // Certains noms (« local-fonts », « window-management »…) manquent au type PermissionName.
          const status = await navigator.permissions.query({ name } as PermissionDescriptor);
          if (status.state === 'granted') granted.push(name);
        } catch {
          // Nom non pris en charge par ce navigateur : ignoré.
        }
      }
      return granted;
    },

    async fetchSelf(maxBytes: number): Promise<SelfFetch> {
      let response: Response;
      try {
        response = await fetch(location.href, { credentials: 'include', cache: 'force-cache' });
      } catch {
        return { ok: false, reason: 'network' };
      }
      if (!response.ok) return { ok: false, reason: 'http', status: response.status };
      const length = Number(response.headers.get('content-length') ?? '0');
      if (length > maxBytes) return { ok: false, reason: 'too-large' };
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > maxBytes) return { ok: false, reason: 'too-large' };
      return {
        ok: true,
        base64: base64(bytes),
        size: bytes.length,
        contentType: response.headers.get('content-type') ?? '',
      };
    },

    fetchDocument(url: string, maxBytes: number): Promise<DocFetch> {
      return fetchLinkedDocument(url, maxBytes);
    },

    async minimum(): Promise<MinimumView> {
      // Un bandeau masqué par CGU Lens est d'abord réaffiché : le refus doit y être visible.
      const wasHidden = hider.active();
      if (wasHidden) {
        stopRehide();
        hider.show();
      }
      const report = await applyMinimum(document, { shadowOpener: opener });
      if (wasHidden && report.status !== 'done') {
        hider.hide(document, { shadowOpener: opener });
        watchRehide();
      }
      for (const change of report.changes) {
        changes.push(change);
        if (report.status !== 'done') markChanged(change.element);
      }
      minimumWritten = report.written;
      clearValidateMark();
      lastScan = scanConsent(document, { shadowOpener: opener });
      if (report.status === 'needs-user') {
        const view = consentView(lastScan);
        const save = lastScan.buttons.find(
          (b) => b.kind === 'save-choices' || b.kind === 'reject-all',
        );
        if (save && view.toggles.length > 0) {
          validateElement = save.element;
          markValidate(save.element);
          showValidateNote(document, t('noteTitle'), t('noteText', save.label), t('close'));
        }
      }
      return {
        status: report.status,
        changes: report.changes.map((change) => ({
          id: change.id,
          label: change.label,
          title: purposeTitle(change.label),
          kind: change.kind,
          from: change.from,
          to: change.to,
          undone: change.undone,
        })),
        failed: report.failed.map((failure) => ({
          label: purposeTitle(failure.toggle.label),
          reason: failure.reason,
        })),
        clicked: report.clicked?.label ?? null,
        clickedKind:
          report.clicked?.kind === 'reject-all' || report.clicked?.kind === 'save-choices'
            ? report.clicked.kind
            : null,
        openedSettings: report.openedSettings,
        closed: report.closed,
        written: report.written.map((change) => ({
          area: change.area,
          key: change.key,
          created: change.before === null,
        })),
        kept: report.kept.map((label) => purposeTitle(label)),
      };
    },

    undoMinimum(): Promise<MinimumUndoView> {
      const { restored, failed } = restoreStorage(document, minimumWritten);
      minimumWritten = [];
      // Le bandeau ne réapparaît qu'au rechargement ; laissé au panneau le temps de répondre.
      setTimeout(() => {
        location.reload();
      }, 300);
      return Promise.resolve({ restored, failed, reloading: true });
    },

    hideBanner(): HideReport {
      const report = hider.hide(document, { shadowOpener: opener });
      if (hider.active()) watchRehide();
      return report;
    },

    showBanner(): void {
      stopRehide();
      hider.show();
    },

    bannerHidden(): boolean {
      return hider.active();
    },

    showPopup(trigger: PopupTrigger): Promise<boolean> {
      return openPopup(this, trigger);
    },

    hidePopup(): void {
      closePopup();
    },
  };
}

export { fetchLinkedDocument };

/** Installe l'interface une seule fois par frame (les injections suivantes la réutilisent). */
export function installPageApi(scope: object = globalThis): PageApi {
  const existing = pageApiOf(scope);
  if (existing?.version === PAGE_API_VERSION) return existing;
  const api = createPageApi();
  Object.defineProperty(scope, '__cguLens', { value: api, configurable: true });
  return api;
}
