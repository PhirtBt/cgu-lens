/**
 * Ouverture des maquettes de consentement dans jsdom, avec le script qui simule le
 * comportement des CMP, et enregistreur de clics et d'envois de formulaire.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { forEachElementDeep, type ShadowOpener } from '../../../src/shared/dom';

export const CONSENT_DIR = join(import.meta.dirname, '..', '..', 'fixtures', 'html', 'consent');
const MOCK_SCRIPT = readFileSync(join(CONSENT_DIR, 'cmp-mock.js'), 'utf8');

interface CmpMock {
  state(key: string): boolean | undefined;
  shadowRootOf(host: Element): ShadowRoot | null;
}

export interface FixturePage {
  dom: JSDOM;
  doc: Document;
  mock: CmpMock;
  /** Équivalent de chrome.dom.openOrClosedShadowRoot pour les maquettes. */
  shadowOpener: ShadowOpener;
  shadowRoots: ShadowRoot[];
}

function hasMock(value: object): value is { __cmpMock: CmpMock } {
  return '__cmpMock' in value;
}

export function openHtml(html: string, url: string): FixturePage {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, runScripts: 'outside-only' });
  const doc = dom.window.document;
  const hosts = Array.from(doc.querySelectorAll('template[data-shadow-mode]'))
    .map((template) => template.parentElement)
    .filter((host): host is HTMLElement => host !== null);
  dom.window.eval(MOCK_SCRIPT);
  const win: object = dom.window;
  if (!hasMock(win)) throw new Error('script de maquette non chargé');
  const mock = win.__cmpMock;
  const shadowRoots = hosts
    .map((host) => mock.shadowRootOf(host))
    .filter((root): root is ShadowRoot => root !== null);
  const shadowOpener: ShadowOpener = (element) => mock.shadowRootOf(element) ?? element.shadowRoot;
  return { dom, doc, mock, shadowOpener, shadowRoots };
}

export function openFixture(file: string, url: string): FixturePage {
  return openHtml(readFileSync(join(CONSENT_DIR, file), 'utf8'), url);
}

export interface Recorder {
  /** Cible réelle de chaque clic émis dans la page (Shadow DOM fermé compris). */
  clicked(): Element[];
  /** Formulaires envoyés (événement submit). */
  submitted: Element[];
  /** Appels à form.submit() ou form.requestSubmit(). */
  programmaticSubmits(): number;
}

/**
 * Écoute en phase de capture sur la fenêtre et sur chaque racine de Shadow DOM : un clic sur un
 * élément d'une racine fermée n'est visible en entier que depuis cette racine.
 */
export function recordInteractions(page: FixturePage): Recorder {
  const paths = new Map<Event, EventTarget[]>();
  const submitted: Element[] = [];
  let programmatic = 0;
  const onClick = (event: Event): void => {
    const path = event.composedPath();
    const known = paths.get(event);
    if (!known || path.length > known.length) paths.set(event, path);
  };
  const onSubmit = (event: Event): void => {
    const target = event.composedPath()[0];
    if (target && (target as Node).nodeType === 1) submitted.push(target as Element);
  };
  const targets: EventTarget[] = [page.dom.window, ...page.shadowRoots];
  for (const target of targets) {
    target.addEventListener('click', onClick, true);
    target.addEventListener('submit', onSubmit, true);
  }
  const formProto = page.dom.window.HTMLFormElement.prototype;
  formProto.submit = () => {
    programmatic++;
  };
  formProto.requestSubmit = () => {
    programmatic++;
  };
  return {
    clicked: () =>
      [...paths.values()]
        .map((path) => path[0])
        .filter(
          (target): target is Element => target !== undefined && (target as Node).nodeType === 1,
        ),
    submitted,
    programmaticSubmits: () => programmatic,
  };
}

/** Boutons, liens et contrôles d'envoi de la page entière, Shadow DOM fermé compris. */
export const FORBIDDEN_SELECTOR =
  'button:not([role="switch"]):not([role="checkbox"]), a[href], area[href], input[type="submit"], input[type="button"], input[type="image"], input[type="reset"], [role="button"], summary';

export function deepElements(page: FixturePage, selector: string): Element[] {
  const found: Element[] = [];
  forEachElementDeep(
    page.doc.documentElement,
    (element) => {
      if (element.matches(selector)) found.push(element);
    },
    { shadowOpener: page.shadowOpener },
  );
  return found;
}
