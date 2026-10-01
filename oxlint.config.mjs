import workiva from '@workiva/oxlint-config';

// Shared preset supplies plugins, correctness/suspicious, denyWarnings,
// reportUnusedDisableDirectives, react-in-jsx-scope, and no-underscore-dangle.
// formatjs and testing-library stay off; this repo has no React intl or Testing Library.
// `.mjs` rather than `oxlint.config.ts`: this package is not "type": "module".
// Oxlint does not auto-discover `.mjs` configs; `pnpm run lint` passes `-c` explicitly.
export default workiva({
  formatJs: false,
  testingLibrary: false,
  options: {
    typeAware: false,
  },
  rules: {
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
