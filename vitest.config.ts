import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
    // Aucun test ignoré n'est toléré : `.skip`/`.only` font échouer la suite (voir tests/unit/meta).
    allowOnly: false,
  },
});
