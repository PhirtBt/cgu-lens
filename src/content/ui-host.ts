/**
 * Hôte unique de l'interface injectée (`#cgu-lens-root`, ignoré par toutes les lectures de la
 * page). Chaque élément d'interface (pop-up, note de validation) y reçoit son propre enfant à
 * Shadow DOM fermé : le CSS du site n'y entre pas. Styles posés par le CSSOM uniquement.
 */
import { UI_HOST_ID } from '../shared/dom';

function neutralize(element: HTMLElement): void {
  element.style.setProperty('all', 'initial', 'important');
  element.style.setProperty('display', 'block', 'important');
}

/** Crée un Shadow DOM fermé dans l'hôte commun (créé au besoin à la fin du document). */
export function attachUi(doc: Document): ShadowRoot {
  let host = doc.getElementById(UI_HOST_ID);
  if (!host) {
    host = doc.createElement('div');
    host.id = UI_HOST_ID;
    neutralize(host);
    doc.documentElement.append(host);
  }
  const own = doc.createElement('div');
  neutralize(own);
  host.append(own);
  return own.attachShadow({ mode: 'closed' });
}
