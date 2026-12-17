import { describe, expect, it } from 'vitest';
import {
  buildDocument,
  checkReadability,
  countWords,
  detectLanguage,
  joinWrappedLines,
  normalizeWhitespace,
  readingMinutes,
  splitSentences,
} from '../../../src/analyzer/text';
import { loadTextFixtures } from './fixtures';

function sentences(text: string): string[] {
  const doc = buildDocument([{ text }], { url: 'about:blank', title: '', kind: 'text' });
  return splitSentences(doc).map((span) => doc.text.slice(span.start, span.end));
}

describe('normalisation et construction du document', () => {
  it('normalise les espaces sans toucher au texte', () => {
    expect(normalizeWhitespace('  Bonjour  le \n\t monde  ')).toBe('Bonjour le monde');
  });

  it('calcule des positions de blocs cohérentes', () => {
    const doc = buildDocument(
      [{ text: 'Titre', isHeading: true }, { text: '' }, { text: 'Premier  paragraphe.', page: 2 }],
      { url: 'https://example.invalid/a.pdf', title: ' Doc ', kind: 'pdf', pageCount: 3 },
    );
    expect(doc.text).toBe('Titre\nPremier paragraphe.');
    expect(doc.blocks).toHaveLength(2);
    for (const block of doc.blocks)
      expect(doc.text.slice(block.start, block.end).length).toBeGreaterThan(0);
    expect(doc.blocks[1]?.page).toBe(2);
    expect(doc.pageCount).toBe(3);
    expect(doc.pagesRead).toBe(2);
    expect(doc.title).toBe('Doc');
    expect(doc.truncated).toBe(false);
  });

  it('tronque à une frontière de bloc et garde la longueur d’origine', () => {
    const blocks = Array.from({ length: 10 }, (_, i) => ({
      text: `Paragraphe numéro ${String(i)}.`,
    }));
    const doc = buildDocument(blocks, {
      url: 'about:blank',
      title: '',
      kind: 'text',
      maxChars: 60,
    });
    expect(doc.truncated).toBe(true);
    expect(doc.text.length).toBeLessThanOrEqual(60);
    expect(doc.text.endsWith('.')).toBe(true);
    expect(doc.originalLength).toBe(blocks.map((b) => b.text).join('\n').length);
  });
});

describe('découpage en phrases', () => {
  it('ne coupe pas après les abréviations courantes', () => {
    expect(sentences('We use data, e.g. your email. It is kept for 3 years.')).toEqual([
      'We use data, e.g. your email.',
      'It is kept for 3 years.',
    ]);
    expect(sentences('Voir l’art. 5 des présentes. M. Dupont est responsable.')).toEqual([
      'Voir l’art. 5 des présentes.',
      'M. Dupont est responsable.',
    ]);
    expect(sentences('Data may go to the U.S. Government agencies on request.')).toHaveLength(1);
  });

  it('coupe sur ! ? et ; suivis d’une majuscule', () => {
    expect(sentences('Attention ! Lisez bien. Vraiment ? Oui; Merci.')).toEqual([
      'Attention !',
      'Lisez bien.',
      'Vraiment ?',
      'Oui;',
      'Merci.',
    ]);
  });

  it('coupe avant une énumération en minuscule suivie d’une majuscule', () => {
    expect(
      sentences('Nothing here gives you rights to those assets. b. We may change the Service.'),
    ).toEqual(['Nothing here gives you rights to those assets.', 'b. We may change the Service.']);
    expect(
      sentences('Les données sont gardées. (c) Le service évolue. iv) Les présentes s’appliquent.'),
    ).toEqual([
      'Les données sont gardées.',
      '(c) Le service évolue.',
      'iv) Les présentes s’appliquent.',
    ]);
    // Une abréviation suivie d'un mot en minuscule ne coupe toujours pas.
    expect(sentences('Some data, i.e. your email, is kept. a. Other data is not.')).toEqual([
      'Some data, i.e. your email, is kept.',
      'a. Other data is not.',
    ]);
  });

  it('ne fusionne jamais deux blocs', () => {
    const doc = buildDocument([{ text: 'Titre sans point' }, { text: 'suite du texte.' }], {
      url: 'about:blank',
      title: '',
      kind: 'text',
    });
    const spans = splitSentences(doc);
    expect(spans.map((s) => s.blockIndex)).toEqual([0, 1]);
    // Un titre court n'est pas non plus recollé à la lecture.
    expect(joinWrappedLines(doc, spans).map((s) => s.parts.length)).toEqual([1, 1]);
  });

  it('texte à retours à la ligne forcés : la phrase coupée est lue d’un seul tenant', () => {
    // CU de Doctolib archivées par Open Terms Archive : une ligne par paragraphe Markdown.
    const lines = [
      'Doctolib est libre de modifier les présentes CU à tout moment,',
      'notamment afin de prendre en compte toute modification du Site,',
      'et/ou technique. En cas de modification(s) significative(s)',
      'apportée(s) au Site, Doctolib en',
      'informera l’Utilisateur par tout moyen et moyennant un préavis',
      'raisonnable.',
      'Article 19 : droit applicable',
    ];
    const doc = buildDocument(
      lines.map((text) => ({ text })),
      { url: 'about:blank', title: '', kind: 'text' },
    );
    const joined = joinWrappedLines(doc, splitSentences(doc)).map((sentence) =>
      sentence.parts.map((part) => part.blockIndex),
    );
    // « …à tout moment, » + « notamment… » + « et/ou technique. » ; puis « En cas de… » jusqu'à
    // « raisonnable. » (« modification(s) » ne clôt pas la phrase) ; le titre reste seul.
    expect(joined).toEqual([[0, 1, 2], [2, 3, 4, 5], [6]]);
  });
});

describe('mots, durée de lecture, langue, lisibilité', () => {
  it('compte les mots et la durée de lecture (200 mots/min, arrondi supérieur)', () => {
    expect(countWords('Un deux, trois — 4 !')).toBe(4);
    expect(readingMinutes(0)).toBe(0);
    expect(readingMinutes(1)).toBe(1);
    expect(readingMinutes(200)).toBe(1);
    expect(readingMinutes(201)).toBe(2);
  });

  it('détecte la langue des fixtures réelles', () => {
    for (const fixture of loadTextFixtures()) {
      expect(detectLanguage(fixture.doc.text).language, fixture.name).toBe(
        fixture.name.startsWith('fr-') ? 'fr' : 'en',
      );
    }
  });

  it('renvoie « other » pour une langue non prise en charge ou un texte trop court', () => {
    const spanish =
      'Estos términos regulan el uso del servicio. Usted acepta que podemos modificar estos términos en cualquier momento y que debe revisarlos con regularidad para estar informado de los cambios.';
    expect(detectLanguage(spanish).language).toBe('other');
    expect(detectLanguage('Bonjour').language).toBe('other');
  });

  it('juge lisibles les fixtures réelles', () => {
    for (const fixture of loadTextFixtures()) {
      expect(checkReadability(fixture.doc.text), fixture.name).toEqual({ readable: true });
    }
  });

  it('rejette les textes illisibles avec une raison', () => {
    expect(checkReadability('court').reason).toBe('too-short');
    expect(checkReadability('12345 67890 '.repeat(40)).reason).toBe('not-letters');
    expect(checkReadability('Donn�es �t� '.repeat(40)).reason).toBe('replacement-chars');
    expect(checkReadability(`${'a'.repeat(40)} `.repeat(10)).reason).toBe('garbled');
    expect(checkReadability('Les donnÃ©es sont conservÃ©es ici. '.repeat(20)).reason).toBe(
      'mojibake',
    );
  });
});
