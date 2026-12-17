/**
 * Classement des libellés des formulaires de consentement (FR/EN).
 */
import { rx } from '../analyzer/regex';

export type PurposeKind =
  /** Cookies strictement nécessaires : jamais modifiés. */
  | 'essential'
  /** Case « J'accepte les CGU » : jamais touchée. */
  | 'terms-acceptance'
  /** Publicité, mesure d'audience, profilage, réseaux sociaux, partenaires… : décochés. */
  | 'non-essential'
  /** Newsletter, offres commerciales ou partage avec des partenaires dans un formulaire : décochés. */
  | 'marketing-optin'
  /** Libellé non reconnu : laissé tel quel. */
  | 'unknown';

/**
 * Contexte d'une case :
 * - `cmp` : plateforme de consentement reconnue. Une finalité non identifiée (souvent un nom de
 *   partenaire) n'est pas essentielle : le choix protecteur est de la décocher ;
 * - `banner` : bandeau de consentement générique. Seules les finalités reconnues sont traitées ;
 * - `form` : formulaire ordinaire. Seules la newsletter, les offres et le partage sont traités.
 */
export type PurposeContext = 'cmp' | 'banner' | 'form';

export type ButtonKind =
  'accept-all' | 'reject-all' | 'save-choices' | 'settings' | 'purchase' | 'submit' | 'other';

const TERMS_ACCEPTANCE = rx(
  "\\b(?:j['’]accepte|j['’]ai lu|accepter|je reconnais|en cochant|i (?:have read|agree|accept|acknowledge)|agree to|accept the)\\b[^.]{0,80}\\b(?:CGU|CGV|CGA|CGS|conditions|termes|terms|politique|policy|contrat|agreement|règlement|EULA)\\b",
);

/** Noms de contrat sans ambiguïté : une case qui les cite n'est jamais une simple inscription. */
const TERMS_NOUN = rx(
  "\\b(?:CGU|CGV|CGA|CGS|conditions (?:générales|d['’]utilisation|de vente|particulières)|termes et conditions|terms(?: of (?:service|use)| and conditions)?|EULA|contrat de licence|règlement (?:du jeu|intérieur))\\b",
);

/** Négations courantes devant un mot « essentiel » : « non essentiels », « not necessary »… */
const NOT_BEFORE = '(?<!\\bnon[- ]?)(?<!\\bnot )(?<!\\bpas )';

const ESSENTIAL = rx(
  `${NOT_BEFORE}\\b(?:strictement nécessaires?|nécessaires?|essentiel(?:le)?s?|indispensables?|fonctionnel(?:le)?s? (?:requis|obligatoires?)|techniques?|obligatoires?|toujours actifs?|toujours activés?|sécurité|strictly necessary|necessary|essential|required|always active|security)\\b`,
);

const NON_ESSENTIAL = rx(
  "\\b(?:publicit\\w*|pub|annonces?|marketing|ciblage|ciblée?s?|personnalis\\w*|profil\\w*|mesure d['’]audience|audience|statisti\\w*|analyti\\w*|analyse|performance|réseaux sociaux|social|médias sociaux|partenaires?|vendors?|fournisseurs?|tiers|third[- ]part(?:y|ies)|advertis\\w*|ads?|targeting|tracking|traceurs?|preferences?|préférences?|fonctionnalités?|functional(?:ity)?|intérêt légitime|legitimate interests?|géolocalisation|geolocation|precise location|données de localisation|device (?:scanning|characteristics)|stocker (?:et/ou|ou) accéder|store and/or access|contenus? personnalisés?|personali[sz]ed|cookies? (?:tiers|de mesure|publicitaires?))\\b",
);

const MARKETING_OPTIN = rx(
  "\\b(?:newsletters?|lettres? d['’]information|infolettres?|offres? (?:commerciales?|promotionnelles?|personnalisées?|de (?:nos )?partenaires)|bons plans|actualités et offres|communications? (?:commerciales?|marketing|promotionnelles?)|recevoir (?:des|nos|les|par e-?mail) (?:offres|e-?mails|actualités|informations|communications|promotions)|marketing (?:e-?mails?|communications?)|promotional|special offers|offers from (?:us|our partners)|partenaires commerciaux|(?:partage|transmission|communication|cession) de (?:mes|vos) (?:données|coordonnées|informations)|(?:share|sharing) (?:my|your) (?:data|personal data|information|details|e-?mail)|(?:mes|vos) (?:données|coordonnées) (?:soient |puissent être )?(?:partagées|transmises|communiquées|cédées))\\b",
);

/** Intitulé d'une ligne : ce qui précède la première description (ponctuation ou tiret). */
export function purposeTitle(label: string): string {
  const [first = ''] = label.split(/[.:;!?]\s|\s[-–—|]\s/u);
  return first.trim().slice(0, 80);
}

/** Libellé de bouton de validation porté par une case (« Tout accepter » en interrupteur). */
export function isValidationLabel(label: string): boolean {
  if (label.length > 40) return false;
  const kind = classifyButton(label, false);
  return (
    kind === 'accept-all' || kind === 'reject-all' || kind === 'save-choices' || kind === 'purchase'
  );
}

/** Classe une case ou un interrupteur d'après son libellé et son contexte. */
export function classifyPurpose(label: string, context: PurposeContext): PurposeKind {
  const marketing = MARKETING_OPTIN.test(label);
  if (TERMS_ACCEPTANCE.test(label) && (TERMS_NOUN.test(label) || !marketing)) {
    return 'terms-acceptance';
  }
  if (marketing) return 'marketing-optin';
  if (context === 'form') return 'unknown';
  const title = purposeTitle(label);
  // Un intitulé qui mêle « nécessaires » et autre chose reste intouché : prudence.
  if (ESSENTIAL.test(title)) return 'essential';
  if (NON_ESSENTIAL.test(title)) return 'non-essential';
  if (ESSENTIAL.test(label)) return 'essential';
  if (NON_ESSENTIAL.test(label)) return 'non-essential';
  return context === 'cmp' ? 'non-essential' : 'unknown';
}

const ACCEPT_ALL = rx(
  "^(?:tout accepter|accepter tout|tout accepter et (?:fermer|continuer)|accepter (?:et|&) (?:fermer|continuer)|accepter les cookies|accepter tous les cookies|tout autoriser|autoriser tous?(?: les cookies)?|j['’]accepte(?: tout)?|accepter|ok pour moi|c['’]est ok|accept(?: all)?(?: cookies)?|accept (?:&|and) (?:close|continue)|allow all(?: cookies)?|allow cookies|agree(?: (?:and|&) (?:close|proceed|continue))?|i agree|i accept|yes,? i agree|ok|okay|d['’]accord|oui|got it|compris|continuer(?: et accepter)?)$",
);
const REJECT_ALL = rx(
  '^(?:tout refuser|refuser tout|refuser(?: et fermer)?|refuser les cookies(?: non essentiels)?|refuser tous les cookies|tout rejeter|rejeter(?: tout)?|continuer sans accepter|non merci|je refuse|reject(?: all)?(?: cookies)?|reject (?:non-essential|optional|additional) cookies|decline(?: all)?(?: cookies)?|deny(?: all)?|refuse all|i decline|no,? thanks|necessary (?:cookies )?only|only necessary(?: cookies)?|use necessary cookies only|essential (?:cookies )?only|required only|nécessaires uniquement|uniquement les (?:cookies )?nécessaires|cookies nécessaires uniquement)$',
);
const SAVE = rx(
  '\\b(?:enregistrer|sauvegarder|valider|confirmer|appliquer|save|confirm|submit|apply|(?:allow|autoriser) (?:la )?s[ée]lection|accepter (?:la|ma) s[ée]lection)\\b',
);
const SETTINGS = rx(
  '\\b(?:paramétrer|paramètres|personnaliser|gérer|préférences|choix|je choisis|choisir|en savoir plus|settings|customi[sz]e|manage|preferences|options|more options|options avancées|more choices)\\b',
);
const PURCHASE = rx(
  "\\b(?:acheter|payer|commander|s['’]abonner|m['’]abonner|je m['’]abonne|abonnez-vous|abonnement|souscrire|buy|pay|purchase|order|checkout|subscribe)\\b",
);

export function normalizeLabel(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function classifyButton(label: string, isSubmit: boolean): ButtonKind {
  // Symboles décoratifs autour du libellé : « ✓ Tout accepter », « Continuer sans accepter → ».
  const text = normalizeLabel(label).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (PURCHASE.test(text)) return 'purchase';
  if (REJECT_ALL.test(text)) return 'reject-all';
  if (ACCEPT_ALL.test(text)) return 'accept-all';
  if (SAVE.test(text)) return 'save-choices';
  if (SETTINGS.test(text)) return 'settings';
  return isSubmit ? 'submit' : 'other';
}

/** Création d'un compte ou inscription : jamais activée par CGU Lens. */
export const ACCOUNT_CREATION = rx(
  "\\b(?:créer (?:un|mon|votre) compte|création (?:de|du) compte|s['’]inscrire|je m['’]inscris|inscrivez-vous|inscription|sign ?up|create (?:an |your |my )?account|register|join now)\\b",
);

/** Formulaire de commande : ses cases « offres » sont décochées comme dans une inscription. */
export const ORDER_FORM = rx(
  '\\b(?:commander|valider (?:ma |la |votre )?commande|passer (?:la |ma )?commande|finaliser (?:ma |la |votre )?commande|paiement|payer|checkout|place (?:my |your )?order|complete (?:my |your )?(?:order|purchase))\\b',
);

/** Formulaire dont l'objet même est l'abonnement à une lettre d'information : jamais touché. */
export const NEWSLETTER_FORM = rx(
  "\\b(?:newsletters?|lettres? d['’]information|infolettres?|mailing list)\\b",
);

/** Mur de cookies ou « accepter ou payer ». */
export const COOKIE_WALL = rx(
  "(?:\\baccept(?:er|ez) (?:les cookies |tous les cookies )?ou (?:vous )?(?:abonner|abonnez|payer|payez|souscrire|souscrivez)\\b|\\b(?:abonnez-vous|abonnement) (?:pour|afin de) (?:refuser|naviguer sans|continuer sans|accéder sans)\\b|\\bsans (?:publicité|cookies?)\\b[^.]{0,60}(?:\\babonn\\w*|€|\\beuros?\\b)|\\bpay or (?:accept|consent|ok)\\b|\\bconsent or pay\\b|\\baccept (?:cookies |all cookies )?or (?:subscribe|pay)\\b|\\bsubscribe to (?:browse|continue|read) without (?:ads|cookies|tracking)\\b|\\bcontentpass\\b|\\bpur ?abo\\b|\\brefuser et (?:s['’]abonner|payer)\\b)",
);

/** Vocabulaire qui identifie un bandeau de consentement générique. */
export const CONSENT_VOCABULARY = rx(
  '\\b(?:cookies?|traceurs?|consentement|vos choix|partenaires|finalités|consent|vendors|purposes|your choices|privacy settings|paramètres de confidentialité)\\b',
);
