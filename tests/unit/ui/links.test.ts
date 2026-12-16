/** Liens vers un passage : fragment de texte pour une page, numéro de page pour un PDF. */
import { describe, expect, it } from 'vitest';
import { encodeFragmentTerm, pdfPageUrl, textFragmentUrl } from '../../../src/ui/links';
import hostile from '../../fixtures/inputs/hostile-urls.json';

describe('liens vers un passage', () => {
  it('encode les caractères réservés des fragments de texte', () => {
    expect(encodeFragmentTerm('e-mail, données & cookies')).toBe(
      'e%2Dmail%2C%20donn%C3%A9es%20%26%20cookies',
    );
  });

  it('cite une phrase courte en entier et remplace l’ancre existante', () => {
    expect(
      textFragmentUrl('https://exemple.invalid/cgu#haut', 'Nous pouvons modifier ces conditions.'),
    ).toBe('https://exemple.invalid/cgu#:~:text=Nous%20pouvons%20modifier%20ces%20conditions.');
  });

  it('désigne une citation longue par ses premiers et derniers mots', () => {
    const quote =
      'Nous pouvons modifier les présentes conditions à tout moment et sans préavis, selon notre seule appréciation, pour quelque raison que ce soit.';
    expect(textFragmentUrl('https://exemple.invalid/cgu', quote)).toBe(
      'https://exemple.invalid/cgu#:~:text=Nous%20pouvons%20modifier%20les%20pr%C3%A9sentes,quelque%20raison%20que%20ce%20soit.',
    );
  });

  it('refuse les adresses qui ne sont pas des pages web ou des fichiers', () => {
    expect(textFragmentUrl(hostile.scriptUrl, 'texte')).toBeNull();
    expect(textFragmentUrl(hostile.dataUrl, 'texte')).toBeNull();
    expect(textFragmentUrl('chrome://settings/', 'texte')).toBeNull();
    expect(textFragmentUrl('https://exemple.invalid/', '   ')).toBeNull();
  });

  it('ouvre un PDF à la bonne page', () => {
    expect(pdfPageUrl('https://exemple.invalid/cgu.pdf#zoom=50', 3)).toBe(
      'https://exemple.invalid/cgu.pdf#page=3',
    );
    expect(pdfPageUrl('file:///home/moi/cgu.pdf', 1)).toBe('file:///home/moi/cgu.pdf#page=1');
    expect(pdfPageUrl('https://exemple.invalid/cgu.pdf', 0)).toBeNull();
    expect(pdfPageUrl(hostile.scriptUrl, 2)).toBeNull();
  });
});
