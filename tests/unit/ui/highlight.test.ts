/** Recherche d'une citation dans la page (espaces et balises ignorés, Shadow DOM compris). */
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { findQuoteRange } from '../../../src/content/highlight';

function page(html: string): Document {
  return new JSDOM(`<!doctype html><html><body>${html}</body></html>`).window.document;
}

describe('surlignage d’une citation', () => {
  it('retrouve la citation malgré les balises et les retours à la ligne', () => {
    const doc = page(
      '<p>Nous pouvons <strong>modifier</strong>\n   ces conditions <em>sans préavis</em>.</p>',
    );
    const range = findQuoteRange(doc, 'Nous pouvons modifier ces conditions sans préavis.');
    expect(range?.toString()).toBe('Nous pouvons modifier\n   ces conditions sans préavis.');
  });

  it('cherche aussi dans un Shadow DOM, mais jamais dans les scripts', () => {
    const doc = page('<div id="hote"></div><script>var x = "Vos données sont vendues.";</script>');
    const host = doc.getElementById('hote');
    if (!host) throw new Error('hôte absent');
    const root = host.attachShadow({ mode: 'open' });
    const paragraph = doc.createElement('p');
    paragraph.textContent = 'Vos données sont partagées avec nos partenaires.';
    root.append(paragraph);
    expect(
      findQuoteRange(doc, 'Vos données sont partagées avec nos partenaires.')?.toString(),
    ).toBe('Vos données sont partagées avec nos partenaires.');
    expect(findQuoteRange(doc, 'Vos données sont vendues.')).toBeNull();
  });

  it('ne renvoie rien pour une citation absente ou vide', () => {
    const doc = page('<p>Texte de la page.</p>');
    expect(findQuoteRange(doc, 'Texte absent de la page.')).toBeNull();
    expect(findQuoteRange(doc, '  ')).toBeNull();
  });
});
