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
    // Keep non-null assertions and functions with three or more parameters out of the codebase.
    'typescript/no-non-null-assertion': 'error',
    'eslint/max-params': ['error', { max: 3 }],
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
    {
      // The browser runtime Chromium loads as-is; it is plain JavaScript kept apart from the
      // TypeScript conventions.
      files: ['skills/tpm-highlights-video/references/composition/reel.js'],
      rules: { 'eslint/max-params': 'off' },
    },
  ],
  ignorePatterns: [
    '**/node_modules/**',
    '**/.pnpm-store/**',
    // A vendored esbuild bundle of the initiative CLI; copied whole, never edited here.
    'skills/tpm-pillar-review-deck/scripts/initiative.mjs',
  ],
});

// The preset's `OxlintConfig` type omits `$schema`, so it is added after the call.
const withSchema: OxlintConfig & { $schema: string } = {
  $schema: './node_modules/oxlint/configuration_schema.json',
  ...config,
};

export default withSchema;
