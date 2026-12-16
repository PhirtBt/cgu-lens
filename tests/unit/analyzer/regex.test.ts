import { describe, expect, it } from 'vitest';
import { rx, rxCase, unicodeSource } from '../../../src/analyzer/regex';

describe('expressions régulières Unicode', () => {
  it('\\w et \\b reconnaissent les lettres accentuées', () => {
    // Avec les \b et \w natifs (ASCII), ces deux tests échouent.
    expect(rx('\\bpublicit\\w*\\b').exec('des publicités ciblées')?.[0]).toBe('publicités');
    expect(rx('\\brenouvel\\w* automatiquement\\b').test('il est renouvelé automatiquement')).toBe(
      true,
    );
    expect(rx('\\bété\\b').test('cet été-là')).toBe(true);
    expect(rx('\\bles\\b').test('éclesiastique')).toBe(false);
  });

  it('réécrit \\w aussi à l’intérieur des classes', () => {
    expect(unicodeSource('[\\w-]+')).toBe('[\\p{L}\\p{N}_-]+');
    expect(rx('^[\\w-]+$').test('sous-licence')).toBe(true);
    expect(rx('^[\\w-]+$').test('sous licence')).toBe(false);
  });

  it('laisse intactes les autres séquences d’échappement', () => {
    expect(unicodeSource('\\d+\\.\\s')).toBe('\\d+\\.\\s');
    // « \\\\b » : barre oblique littérale suivie de « b », pas une frontière.
    expect(unicodeSource('a\\\\b')).toBe('a\\\\b');
    expect(rx('a\\\\b').test('a\\b')).toBe(true);
  });

  it('applique les drapeaux attendus', () => {
    expect(rx('x').flags).toBe('iu');
    expect(rx('x', 'i').flags).toBe('iu');
    expect(rxCase('IA').flags).toBe('u');
    expect(rxCase('\\bIA\\b').test('une ia')).toBe(false);
    expect(rxCase('\\bIA\\b').test('une IA')).toBe(true);
  });
});
