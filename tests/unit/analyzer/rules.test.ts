import { describe, expect, it } from 'vitest';
import { analyzeExcerpt } from '../../../src/analyzer/analyze';
import { CATALOG_VERSION, RULES, RULES_BY_ID, getRule } from '../../../src/analyzer/rules';
import { loadLabeled } from './evaluation';
import { loadRuleCases } from './fixtures';

const SEVERITIES = new Set(['red', 'orange', 'green']);

describe('catalogue de règles', () => {
  it('a une version sémantique', () => {
    expect(CATALOG_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('contient les 10 points rouges, 4 orange et les points verts demandés', () => {
    const ids = (severity: string) =>
      RULES.filter((rule) => rule.severity === severity).map((rule) => rule.id);
    expect(ids('red')).toEqual([
      'content-license-broad',
      'data-sale-sharing',
      'cross-site-tracking',
      'ai-training',
      'mandatory-arbitration',
      'class-action-waiver',
      'unilateral-change',
      'auto-renewal',
      'unlimited-retention',
      'transfer-outside-eu',
    ]);
    expect(ids('orange')).toEqual([
      'liability-limitation',
      'termination-discretion',
      'partner-sharing',
      'foreign-law',
    ]);
    expect(ids('green').length).toBeGreaterThanOrEqual(3);
  });

  it('a des identifiants uniques et des champs complets', () => {
    expect(RULES_BY_ID.size).toBe(RULES.length);
    for (const rule of RULES) {
      expect(rule.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(SEVERITIES.has(rule.severity)).toBe(true);
      expect(rule.label.length).toBeGreaterThan(5);
      expect(rule.explanation.length).toBeGreaterThan(20);
      expect(rule.labelEn.length).toBeGreaterThan(5);
      expect(rule.explanationEn.length).toBeGreaterThan(20);
      expect(rule.patterns.fr.length).toBeGreaterThan(0);
      expect(rule.patterns.en.length).toBeGreaterThan(0);
      for (const set of [...rule.patterns.fr, ...rule.patterns.en]) {
        expect(set.any.length).toBeGreaterThan(0);
        for (const pattern of [...(set.all ?? []), ...set.any]) {
          // Pas de drapeau global : `test()` ne doit pas dépendre d'un état `lastIndex`.
          expect(pattern.flags).not.toContain('g');
          expect(pattern.flags).toContain('u');
        }
      }
    }
  });

  it('ne référence que des règles existantes (verts déduits, suppressions)', () => {
    for (const rule of RULES) {
      if (rule.negatedGreenRuleId !== undefined) {
        expect(getRule(rule.negatedGreenRuleId).severity).toBe('green');
      }
      for (const other of rule.suppressedBy ?? []) expect(RULES_BY_ID.has(other)).toBe(true);
    }
    expect(() => getRule('inexistante')).toThrow();
  });
});

describe('chaque règle se déclenche sur un cas réel', () => {
  const items = [
    ...loadLabeled('dev'),
    ...loadLabeled('test'),
    ...loadRuleCases().map((item) => ({ ...item, set: 'cases' as const })),
  ];

  for (const rule of RULES) {
    it(`${rule.id} (${rule.severity})`, () => {
      const labeled = items.filter((item) => item.expected.includes(rule.id));
      expect(labeled.length, `aucun cas réel étiqueté pour ${rule.id}`).toBeGreaterThan(0);
      const detected = labeled.filter((item) =>
        analyzeExcerpt(item.text, item.lang).some((finding) => finding.ruleId === rule.id),
      );
      expect(detected.length, `aucun cas réel détecté pour ${rule.id}`).toBeGreaterThan(0);
    });
  }

  it('cas réels ciblés : résultat exact attendu', () => {
    for (const item of loadRuleCases()) {
      const predicted = [
        ...new Set(analyzeExcerpt(item.text, item.lang).map((finding) => finding.ruleId)),
      ].sort();
      expect(predicted, item.id).toEqual([...item.expected].sort());
    }
  });
});
