import { defineConfig } from 'oxlint';

/**
 * Same defaults as `@workiva/oxlint-config` `workiva({ formatJs: false, testingLibrary: false })`.
 *
 * TODO(golden-path): When `@workiva/oxlint-config` is published to the Workiva npm registry
 * (JFrog), replace this inlined preset with:
 *   import workiva from "@workiva/oxlint-config";
 *   export default workiva({ formatJs: false, testingLibrary: false });
 * and drop the duplicated rule list below. Search the repo for "oxlint-config" / "JFrog".
 *
 * Until then, formatjs and testing-library rules need React/intl test code this repo does not have.
 * `.mjs` rather than the preset's `oxlint.config.ts`: this package is not `"type": "module"`.
 * Oxlint does not auto-discover `.mjs` configs; `pnpm run lint` passes `-c` explicitly.
 */
export default defineConfig({
  plugins: ['eslint', 'typescript', 'oxc', 'import', 'react'],
  categories: {
    correctness: 'error',
    suspicious: 'warn',
  },
  options: {
    denyWarnings: true,
    reportUnusedDisableDirectives: 'warn',
    typeAware: false,
  },
  rules: {
    'react/react-in-jsx-scope': 'off',
    'no-underscore-dangle': 'off',
    'eslint/no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      },
    ],
  },
  env: {
    node: true,
  },
  ignorePatterns: [
    '**/node_modules/**',
    'skills/**/references/vendor/**',
    '**/.venv/**',
    '**/.pnpm-store/**',
  ],
});
