/**
 * Chargement des fixtures textuelles réelles (voir tests/fixtures/README.md pour les sources).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildDocument, type RawBlock } from '../../../src/analyzer/text';
import type { SourceDocument } from '../../../src/shared/types';

export const FIXTURES_DIR = join(import.meta.dirname, '..', '..', 'fixtures');

export interface TextFixture {
  name: string;
  raw: string;
  doc: SourceDocument;
}

export function blocksFromText(raw: string): RawBlock[] {
  return raw.split(/\n{2,}/).map((text) => ({ text }));
}

export function loadTextFixtures(): TextFixture[] {
  const dir = join(FIXTURES_DIR, 'texts');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.txt'))
    .sort()
    .map((name) => {
      const raw = readFileSync(join(dir, name), 'utf8');
      const doc = buildDocument(blocksFromText(raw), {
        url: `https://fixtures.invalid/${name}`,
        title: name,
        kind: 'text',
      });
      return { name, raw, doc };
    });
}

export interface RuleCase {
  id: string;
  lang: 'fr' | 'en';
  source: string;
  url: string;
  retrieved: string;
  text: string;
  expected: string[];
}

export function loadRuleCases(): RuleCase[] {
  return JSON.parse(
    readFileSync(join(FIXTURES_DIR, 'labeled', 'rule-cases.json'), 'utf8'),
  ) as RuleCase[];
}
