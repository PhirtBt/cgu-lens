/**
 * Aucun test désactivé : la suite échoue si un fichier de test contient .skip, .only, .todo,
 * xit/xdescribe ou une condition d'exécution (.skipIf/.runIf).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const TESTS = join(ROOT, 'tests');
const FORBIDDEN =
  /\b(?:it|test|describe|suite|bench)\s*\.\s*(?:skip|only|todo|fixme|skipIf|runIf)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(/;

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'fixtures' ? [] : testFiles(path);
    return /\.(?:test|spec)\.ts$/.test(name) ? [path] : [];
  });
}

describe('tests désactivés', () => {
  it('aucun fichier de test unitaire ou de bout en bout n’en contient', () => {
    const files = testFiles(TESTS);
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((file) => FORBIDDEN.test(readFileSync(file, 'utf8')));
    expect(offenders.map((file) => relative(ROOT, file))).toEqual([]);
  });

  it('le motif reconnaît bien les formes interdites', () => {
    // Échantillons assemblés à l'exécution : ce fichier ne contient lui-même aucune forme interdite.
    const samples = [
      ['it', 'skip('],
      ['test', 'only('],
      ['describe', 'todo('],
      ['test', 'fixme('],
      ['it', 'skipIf('],
    ].map((parts) => parts.join('.'));
    samples.push(['x', 'it('].join(''));
    for (const sample of samples) {
      expect(FORBIDDEN.test(sample), sample).toBe(true);
    }
    expect(FORBIDDEN.test('it(')).toBe(false);
  });
});
