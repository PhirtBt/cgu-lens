/** docs/RULES.md décrit exactement le catalogue livré (identifiants, version, gravité). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_VERSION, RULES } from '../../../src/analyzer/rules';

const doc = readFileSync(join(import.meta.dirname, '..', '..', '..', 'docs', 'RULES.md'), 'utf8');

const SECTIONS = { red: 'rouge', orange: 'orange', green: 'vert' } as const;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('documentation du catalogue', () => {
  it('porte la version du catalogue', () => {
    expect(doc.split('\n')[0]).toBe(`# Catalogue de règles (version ${CATALOG_VERSION})`);
  });

  it('liste chaque règle une fois, dans la section de sa gravité, avec son libellé', () => {
    const listed = [...doc.matchAll(/^\|\s*`([a-z-]+)`\s*\|/gm)].map((match) => match[1]);
    expect([...listed].sort()).toEqual(RULES.map((rule) => rule.id).sort());
    const sections = doc.split(/^## /m);
    for (const rule of RULES) {
      const row = new RegExp(`^\\|\\s*\`${rule.id}\`\\s*\\|\\s*${escape(rule.label)}\\s*\\|`, 'm');
      const section = sections.find((text) => row.test(text));
      expect(section?.split('\n')[0], rule.id).toContain(`(${SECTIONS[rule.severity]})`);
    }
  });
});
