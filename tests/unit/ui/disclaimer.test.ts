/**
 * « Aide à la lecture, pas un avis juridique » : une mention discrète par écran (panneau et page
 * des réglages), jamais répétée ailleurs dans l'interface.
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
  it('apparaît au plus deux fois dans l’interface : pied du panneau et pied des réglages', () => {
    const uses: string[] = [];
    for (const path of files(SRC)) {
      const source = readFileSync(path, 'utf8');
      const count =
        (source.match(/data-i18n="disclaimer"/g) ?? []).length +
        (source.match(/t\(\s*'disclaimer'\s*\)/g) ?? []).length;
      for (let i = 0; i < count; i++) uses.push(relative(SRC, path).split(sep).join('/'));
    }
    expect(uses.sort()).toEqual(['ui/dashboard.html', 'ui/panel.html']);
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
