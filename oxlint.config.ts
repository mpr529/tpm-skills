import type { OxlintConfig } from 'oxlint';
import workiva from '@workiva/oxlint-config';

const config = workiva({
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
    'typescript/ban-ts-comment': [
      'error',
      {
        'ts-nocheck': true,
        'ts-ignore': true,
        'ts-expect-error': 'allow-with-description',
        minimumDescriptionLength: 10,
      },
    ],
  },
  env: {
    node: true,
  },
  overrides: [
    {
      files: ['**/*.ts'],
      env: { node: true },
    },
  ],
  ignorePatterns: [
    '**/node_modules/**',
    'skills/**/references/vendor/**',
    '**/.venv/**',
    '**/.pnpm-store/**',
  ],
});

// The preset's `OxlintConfig` type omits `$schema`, so it is added after the call.
const withSchema: OxlintConfig & { $schema: string } = {
  $schema: './node_modules/oxlint/configuration_schema.json',
  ...config,
};

export default withSchema;
