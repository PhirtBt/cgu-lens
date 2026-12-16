/**
 * Évaluation de l'analyseur sur les jeux étiquetés (tests/fixtures/labeled).
 * Les étiquettes du jeu « test » ont été posées avant d'exécuter les règles dessus.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeExcerpt } from '../../../src/analyzer/analyze';
import { RULES } from '../../../src/analyzer/rules';

export interface LabeledSentence {
  id: string;
  set: 'dev' | 'test';
  lang: 'fr' | 'en';
  source: string;
  text: string;
  expected: string[];
}

export interface RuleMetrics {
  tp: number;
  fp: number;
  fn: number;
}

export interface EvaluationReport {
  set: string;
  sentences: number;
  positives: number;
  micro: { precision: number; recall: number; f1: number; tp: number; fp: number; fn: number };
  perRule: Record<string, RuleMetrics>;
  errors: { id: string; text: string; expected: string[]; predicted: string[] }[];
}

const FIXTURES = join(import.meta.dirname, '..', '..', 'fixtures', 'labeled');

export function loadLabeled(set: 'dev' | 'test'): LabeledSentence[] {
  return JSON.parse(readFileSync(join(FIXTURES, `${set}.json`), 'utf8')) as LabeledSentence[];
}

function ratio(a: number, b: number): number {
  return b === 0 ? 1 : a / b;
}

export function evaluate(set: 'dev' | 'test'): EvaluationReport {
  const items = loadLabeled(set);
  const perRule: Record<string, RuleMetrics> = {};
  for (const rule of RULES) perRule[rule.id] = { tp: 0, fp: 0, fn: 0 };
  const errors: EvaluationReport['errors'] = [];
  let positives = 0;

  for (const item of items) {
    const predicted = [
      ...new Set(analyzeExcerpt(item.text, item.lang).map((f) => f.ruleId)),
    ].sort();
    const expected = [...item.expected].sort();
    positives += expected.length;
    for (const id of predicted) {
      const metrics = perRule[id];
      if (!metrics) continue;
      if (expected.includes(id)) metrics.tp++;
      else metrics.fp++;
    }
    for (const id of expected) {
      const metrics = perRule[id];
      if (metrics && !predicted.includes(id)) metrics.fn++;
    }
    if (predicted.join() !== expected.join()) {
      errors.push({ id: item.id, text: item.text, expected, predicted });
    }
  }

  const totals = Object.values(perRule).reduce(
    (acc, m) => ({ tp: acc.tp + m.tp, fp: acc.fp + m.fp, fn: acc.fn + m.fn }),
    { tp: 0, fp: 0, fn: 0 },
  );
  const precision = ratio(totals.tp, totals.tp + totals.fp);
  const recall = ratio(totals.tp, totals.tp + totals.fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    set,
    sentences: items.length,
    positives,
    micro: { precision, recall, f1, ...totals },
    perRule,
    errors,
  };
}
