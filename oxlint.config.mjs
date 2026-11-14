import workiva from '@workiva/oxlint-config';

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
