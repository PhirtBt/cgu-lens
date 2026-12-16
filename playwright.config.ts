import { defineConfig } from '@playwright/test';

/**
 * Tests de bout en bout : Chrome réel avec l'extension construite (npm run build avant).
 * Un seul worker : chaque fichier lance son propre navigateur avec l'extension chargée.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 90_000,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off' },
});
