import { describe, expect, it } from 'vitest';
import {
  COOKIE_WALL,
  classifyButton,
  classifyPurpose,
  isValidationLabel,
  purposeTitle,
  type ButtonKind,
  type PurposeContext,
  type PurposeKind,
} from '../../../src/consent/labels';

describe('classement des finalités', () => {
  const CASES: [string, PurposeContext, PurposeKind][] = [
    ['Cookies strictement nécessaires', 'cmp', 'essential'],
    ['Strictly necessary cookies', 'banner', 'essential'],
    ['Toujours actif', 'cmp', 'essential'],
    ['Cookies non essentiels', 'banner', 'unknown'],
    ['Non-essential cookies', 'banner', 'unknown'],
    ['Mesure d’audience', 'banner', 'non-essential'],
    ['Publicité ciblée', 'banner', 'non-essential'],
    ['Cookies de fonctionnalité', 'cmp', 'non-essential'],
    ['Intérêt légitime : mesurer la performance des contenus', 'cmp', 'non-essential'],
    ['Create profiles for personalised advertising', 'cmp', 'non-essential'],
    // Nom de service inconnu : décoché seulement dans une CMP reconnue.
    ['Hotjar', 'cmp', 'non-essential'],
    ['Vidéos intégrées', 'banner', 'unknown'],
    ['Hotjar', 'form', 'unknown'],
    // Intitulé « nécessaires » suivi d'une description qui cite la publicité : intouché.
    ['Cookies nécessaires. Sans eux, ni publicité ni mesure ne fonctionnent.', 'cmp', 'essential'],
    // CGU : jamais touchées, même mêlées à une inscription commerciale.
    ['J’accepte les CGU', 'form', 'terms-acceptance'],
    ['I have read and agree to the Terms of Service', 'form', 'terms-acceptance'],
    [
      'J’accepte les conditions générales et je souhaite recevoir la newsletter',
      'form',
      'terms-acceptance',
    ],
    ['Je souhaite recevoir la newsletter', 'form', 'marketing-optin'],
    [
      'J’accepte que mes coordonnées soient transmises à des partenaires commerciaux',
      'form',
      'marketing-optin',
    ],
    ['Send me special offers', 'form', 'marketing-optin'],
    ['Rester connecté', 'form', 'unknown'],
  ];
  for (const [label, context, kind] of CASES) {
    it(`${label} (${context}) → ${kind}`, () => {
      expect(classifyPurpose(label, context)).toBe(kind);
    });
  }

  it('isole l’intitulé avant la description', () => {
    expect(purposeTitle('Mesure d’audience : statistiques de visite')).toBe('Mesure d’audience');
    expect(purposeTitle('Marketing - publicités sur d’autres sites')).toBe('Marketing');
  });
});

describe('classement des boutons', () => {
  const CASES: [string, ButtonKind][] = [
    ['Tout accepter', 'accept-all'],
    ['✓ Tout accepter', 'accept-all'],
    ['Accepter & Fermer', 'accept-all'],
    ['OK pour moi', 'accept-all'],
    ['Allow all', 'accept-all'],
    ['Tout refuser', 'reject-all'],
    ['Continuer sans accepter →', 'reject-all'],
    ['Non merci', 'reject-all'],
    ['Required Only', 'reject-all'],
    ['Use necessary cookies only', 'reject-all'],
    ['Enregistrer mes choix', 'save-choices'],
    ['Allow selection', 'save-choices'],
    ['Save & exit', 'save-choices'],
    ['Personnaliser', 'settings'],
    ['More Choices', 'settings'],
    ['Je m’abonne', 'purchase'],
    ['Payer 4,99 €', 'purchase'],
    ['Créer mon compte', 'other'],
  ];
  for (const [label, kind] of CASES) {
    it(`${label} → ${kind}`, () => {
      expect(classifyButton(label, false)).toBe(kind);
    });
  }

  it('un bouton d’envoi sans libellé reconnu reste un envoi', () => {
    expect(classifyButton('Créer mon compte', true)).toBe('submit');
  });

  it('repère les libellés de validation portés par une case', () => {
    expect(isValidationLabel('Tout accepter')).toBe(true);
    expect(isValidationLabel('Enregistrer')).toBe(true);
    expect(isValidationLabel('Publicité ciblée')).toBe(false);
  });
});

describe('mur de cookies', () => {
  it('reconnaît « accepter ou payer »', () => {
    expect(COOKIE_WALL.test('Acceptez les cookies ou abonnez-vous pour continuer.')).toBe(true);
    expect(COOKIE_WALL.test('Pay or OK: accept tracking or subscribe.')).toBe(true);
    expect(COOKIE_WALL.test('Nous utilisons des cookies pour mesurer l’audience.')).toBe(false);
  });
});
