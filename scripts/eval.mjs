// Régénère docs/EVALUATION.md à partir des jeux étiquetés (tests/fixtures/labeled).
// Script Node plutôt qu'une variable d'environnement en ligne de commande : fonctionne aussi sous Windows.
import { startVitest } from 'vitest/node';

process.env.WRITE_EVAL = '1';
const vitest = await startVitest('test', ['tests/unit/analyzer/evaluation.test.ts'], {
  run: true,
  watch: false,
});
const failed = vitest.state.getCountOfFailedTests() > 0;
await vitest.close();
process.exitCode = failed ? 1 : 0;
