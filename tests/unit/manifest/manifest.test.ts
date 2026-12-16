/**
 * Le manifeste ne demande que ce que docs/PERMISSIONS.md justifie, ni plus ni moins, et sa
 * politique de sécurité interdit tout code distant ou évalué.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'src', 'manifest.json'), 'utf8')) as Record<
  string,
  unknown
>;
const doc = readFileSync(join(ROOT, 'docs', 'PERMISSIONS.md'), 'utf8');

/** Noms en `code` de la première colonne des tableaux de la section dont le titre cite `key`. */
function documented(key: string): string[] {
  const sections = doc.split(/^## /m);
  const section = sections.find((text) => text.split('\n')[0]?.includes(`(\`${key}\`)`));
  if (section === undefined) throw new Error(`Section absente de PERMISSIONS.md : ${key}`);
  const names: string[] = [];
  for (const line of section.split('\n')) {
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (match?.[1] !== undefined) names.push(match[1]);
  }
  return names.sort();
}

function declared(key: string): string[] {
  const value = manifest[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${key} : liste de chaînes attendue`);
  }
  return [...value].sort();
}

describe('permissions du manifeste', () => {
  for (const key of [
    'permissions',
    'optional_permissions',
    'host_permissions',
    'optional_host_permissions',
  ]) {
    it(`${key} : exactement celles que PERMISSIONS.md justifie`, () => {
      expect(declared(key)).toEqual(documented(key));
    });
  }

  it('ne lit aucune page sans clic : ni accès aux sites ni script de contenu à l’installation', () => {
    expect(declared('host_permissions')).toEqual([]);
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.web_accessible_resources).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
  });

  it('impose une politique de sécurité stricte, sans code distant ni eval', () => {
    const csp = (manifest.content_security_policy as { extension_pages?: unknown } | undefined)
      ?.extension_pages;
    expect(typeof csp).toBe('string');
    const directives = new Map(
      String(csp)
        .split(';')
        .map((part) => part.trim().split(/\s+/))
        .filter((parts) => parts[0])
        .map((parts) => [parts[0] ?? '', parts.slice(1)]),
    );
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(String(csp)).not.toMatch(/unsafe-eval|unsafe-inline|https?:|\*/);
  });

  it('vise Chrome 116 ou plus (panneau latéral ouvert par l’icône)', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.minimum_chrome_version).toBe('116');
  });
});
