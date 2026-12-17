/**
 * « Aide à la lecture, pas un avis juridique » : une seule mention discrète, dans les Détails
 * (panneau latéral), jamais dans la fenêtre sur la page ni dans les réglages.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../../src/_locales/en/messages.json';
import fr from '../../../src/_locales/fr/messages.json';

const SRC = join(import.meta.dirname, '..', '..', '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(?:ts|html)$/.test(name) ? [path] : [];
  });
}

describe('mention « pas un avis juridique »', () => {
  it('apparaît une seule fois : pied du panneau Détails', () => {
    const uses: string[] = [];
    for (const path of files(SRC)) {
      const source = readFileSync(path, 'utf8');
      const count =
        (source.match(/data-i18n="disclaimer"/g) ?? []).length +
        (source.match(/t\(\s*'disclaimer'\s*\)/g) ?? []).length;
      for (let i = 0; i < count; i++) uses.push(relative(SRC, path).split(sep).join('/'));
    }
    expect(uses).toEqual(['ui/panel.html']);
  });

  it('n’est répétée dans aucun autre message', () => {
    const repeats = [...Object.entries(fr), ...Object.entries(en)].filter(
      ([key, value]) =>
        key !== 'disclaimer' &&
        /avis juridique|legal advice|conseil juridique/i.test(value.message),
    );
    expect(repeats).toEqual([]);
  });
});
