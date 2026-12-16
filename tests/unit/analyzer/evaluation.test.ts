import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_VERSION } from '../../../src/analyzer/rules';
import { evaluate, type EvaluationReport } from './evaluation';

function pct(value: number): string {
  return `${(value * 100).toFixed(1)} %`;
}

function renderReport(reports: EvaluationReport[]): string {
  const lines: string[] = [
    '# Évaluation de l’analyseur (précision / rappel)',
    '',
    `Catalogue de règles : ${CATALOG_VERSION}. Fichier généré par \`npm run eval\` — ne pas éditer à la main.`,
    '',
    'Méthode : chaque phrase étiquetée (tests/fixtures/labeled) est analysée seule ; un point est un couple',
    '(phrase, règle). Le jeu **dev** a servi à ajuster les règles ; le jeu **test** a été étiqueté avant',
    'toute exécution des règles sur ces phrases et n’a pas servi à les ajuster. Les étiquettes sont le',
    'jugement d’une seule personne : elles comportent une part de subjectivité.',
    '',
    '## Lecture honnête des chiffres',
    '',
    '- Les chiffres du jeu **dev** sont optimistes par construction : les règles ont été corrigées en',
    '  regardant ses erreurs.',
    '- Le jeu **test** est la seule estimation de la performance réelle. Les règles n’ont pas été',
    '  ajustées sur ses erreurs, publiées ci-dessous uniquement par transparence. Toute correction',
    '  future guidée par ces erreurs devra s’accompagner d’un nouveau jeu test étiqueté à l’aveugle.',
    '- Mesure de départ (16/12/2026, avant tout réglage) : dev P 75,9 % / R 53,7 % ; test P 73,7 % /',
    '  R 50,0 %. Après réglage sur dev, le score test est inchangé : les corrections ont visé des',
    '  formulations précises qui ne se retrouvent pas dans le jeu test. En pratique, l’analyseur rate',
    '  environ un point sur deux formulé autrement que dans le catalogue : c’est une aide à la lecture,',
    '  pas une garantie d’exhaustivité.',
    '',
    '## Résultats',
    '',
    '| Jeu | Phrases | Points attendus | VP | FP | FN | Précision | Rappel | F1 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const r of reports) {
    lines.push(
      `| ${r.set} | ${r.sentences} | ${r.positives} | ${r.micro.tp} | ${r.micro.fp} | ${r.micro.fn} | ${pct(r.micro.precision)} | ${pct(r.micro.recall)} | ${pct(r.micro.f1)} |`,
    );
  }
  for (const r of reports) {
    lines.push(
      '',
      `## Détail par règle — jeu ${r.set}`,
      '',
      '| Règle | VP | FP | FN |',
      '| --- | ---: | ---: | ---: |',
    );
    for (const [id, m] of Object.entries(r.perRule)) {
      if (m.tp + m.fp + m.fn > 0) lines.push(`| ${id} | ${m.tp} | ${m.fp} | ${m.fn} |`);
    }
    lines.push('', `### Erreurs (${r.errors.length})`, '');
    for (const e of r.errors) {
      lines.push(
        `- \`${e.id}\` attendu [${e.expected.join(', ')}] / obtenu [${e.predicted.join(', ')}] — « ${e.text.slice(0, 180)}${e.text.length > 180 ? '…' : ''} »`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

describe('évaluation sur jeux étiquetés', () => {
  const dev = evaluate('dev');
  const test = evaluate('test');

  if (process.env.WRITE_EVAL === '1') {
    writeFileSync(
      join(import.meta.dirname, '..', '..', '..', 'docs', 'EVALUATION.md'),
      renderReport([dev, test]),
    );
  }

  it('jeu dev : précision ≥ 0,85 et rappel ≥ 0,75', () => {
    expect(dev.micro.precision).toBeGreaterThanOrEqual(0.85);
    expect(dev.micro.recall).toBeGreaterThanOrEqual(0.75);
  });

  it('jeu test (aveugle) : précision ≥ 0,70 et rappel ≥ 0,50', () => {
    expect(test.micro.precision).toBeGreaterThanOrEqual(0.7);
    expect(test.micro.recall).toBeGreaterThanOrEqual(0.5);
  });
});
