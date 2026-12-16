// Configuration ESLint stricte. Aucune directive « eslint-disable » n'est acceptée :
// `noInlineConfig` les rend inopérantes et `reportUnusedDisableDirectives` les signale.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Interdit l'injection de HTML brut : le texte des pages ne doit jamais passer par ces API. */
const forbiddenDomSinks = [
  {
    selector: "AssignmentExpression[left.property.name='innerHTML']",
    message: 'innerHTML est interdit : utiliser textContent ou des noeuds DOM.',
  },
  {
    selector: "AssignmentExpression[left.property.name='outerHTML']",
    message: 'outerHTML est interdit.',
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
    message: 'insertAdjacentHTML est interdit.',
  },
  {
    selector: "CallExpression[callee.property.name='write'][callee.object.name='document']",
    message: 'document.write est interdit.',
  },
  {
    selector: "CallExpression[callee.property.name='setHTMLUnsafe']",
    message: 'setHTMLUnsafe est interdit.',
  },
];

export default tseslint.config(
  {
    ignores: [
      'node_modules/',
      '.cache/',
      'dist/',
      'dist-e2e/',
      'artifacts/',
      'test-results/',
      'playwright-report/',
      'coverage/',
    ],
  },
  {
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'eslint.config.mjs',
            'scripts/*.mjs',
            'tests/fixtures/html/*.js',
            'tests/fixtures/html/*/*.js',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.browser },
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': ['error', ...forbiddenDomSinks],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-expect-error': true,
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
        },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Le code de l'extension ne doit pas dépendre de Node.js.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path', 'child_process'],
              message: 'API Node interdite dans src/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs', '*.config.ts', 'tests/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Scripts des pages de test (servies au navigateur pendant les tests e2e).
    files: ['tests/fixtures/**/*.js'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },
);
