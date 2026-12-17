import { defineConfig } from '@playwright/test';

/**
 * Essais sur des sites réels (npm run test:real), hors CI : ils dépendent du réseau et de
 * contenus qui changent. Résultats et captures dans docs/sites-reels/.
 */
export default defineConfig({
  testDir: 'tests/real-sites',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 180_000,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off' },
});
