/**
 * Éléments que le module de consentement ne doit jamais activer : boutons (sauf interrupteurs et
 * cases à rôle ARIA), liens, contrôles d'envoi et résumés repliables. Partagé par les tests
 * unitaires (jsdom) et de bout en bout (Chrome).
 */
export const FORBIDDEN_SELECTOR =
  'button:not([role="switch"]):not([role="checkbox"]), a[href], area[href], input[type="submit"], input[type="button"], input[type="image"], input[type="reset"], [role="button"], summary';
