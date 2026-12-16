/**
 * Observation des pages dynamiques : contenu chargé après coup et navigation d'application
 * monopage (SPA). Les changements sont regroupés : on attend que la page soit stable.
 */
import { UI_HOST_ID } from './dom';

export type ChangeReason = 'mutation' | 'navigation';

export interface ObserveOptions {
  /** Délai sans changement avant de relancer la détection. */
  quietMs?: number;
  /** Délai maximal pendant une rafale de changements continue. */
  maxWaitMs?: number;
  onStable: (reason: ChangeReason) => void;
}

export const DEFAULT_QUIET_MS = 800;
export const DEFAULT_MAX_WAIT_MS = 5000;

interface NavigationLike {
  addEventListener(type: 'navigatesuccess', listener: () => void): void;
  removeEventListener(type: 'navigatesuccess', listener: () => void): void;
}

function isOwnUi(node: Node): boolean {
  let current: Node | null = node;
  while (current) {
    if (current.nodeType === 1 && (current as Element).id === UI_HOST_ID) return true;
    const parent: Node | null = current.parentNode;
    current =
      parent ??
      (current.nodeType === 11 && 'host' in current ? (current as ShadowRoot).host : null);
  }
  return false;
}

/** Observe la page ; renvoie une fonction qui arrête l'observation. */
export function observePage(win: Window, options: ObserveOptions): () => void {
  const quietMs = options.quietMs ?? DEFAULT_QUIET_MS;
  const maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  let lastUrl = win.location.href;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingReason: ChangeReason | null = null;

  const fire = () => {
    if (quietTimer !== undefined) clearTimeout(quietTimer);
    if (maxTimer !== undefined) clearTimeout(maxTimer);
    quietTimer = undefined;
    maxTimer = undefined;
    const reason = pendingReason ?? 'mutation';
    pendingReason = null;
    options.onStable(reason);
  };

  const schedule = (reason: ChangeReason) => {
    if (pendingReason !== 'navigation') pendingReason = reason;
    if (quietTimer !== undefined) clearTimeout(quietTimer);
    quietTimer = setTimeout(fire, quietMs);
    maxTimer ??= setTimeout(fire, maxWaitMs);
  };

  const checkUrl = () => {
    if (win.location.href !== lastUrl) {
      lastUrl = win.location.href;
      schedule('navigation');
      return true;
    }
    return false;
  };

  const Observer = (win as Window & typeof globalThis).MutationObserver;
  const observer = new Observer((records) => {
    if (checkUrl()) return;
    if (records.every((record) => isOwnUi(record.target))) return;
    schedule('mutation');
  });
  observer.observe(win.document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  const onHistory = () => {
    checkUrl();
  };
  win.addEventListener('popstate', onHistory);
  win.addEventListener('hashchange', onHistory);
  // API Navigation absente de certains environnements (jsdom, anciens navigateurs).
  const navigation = (win as { navigation?: NavigationLike }).navigation;
  navigation?.addEventListener('navigatesuccess', onHistory);

  return () => {
    observer.disconnect();
    win.removeEventListener('popstate', onHistory);
    win.removeEventListener('hashchange', onHistory);
    navigation?.removeEventListener('navigatesuccess', onHistory);
    if (quietTimer !== undefined) clearTimeout(quietTimer);
    if (maxTimer !== undefined) clearTimeout(maxTimer);
  };
}
