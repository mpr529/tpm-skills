/**
 * The one Oxfmt path glob. `pnpm run format` (package.json), `.lintstagedrc.ts`
 * and the Oxfmt bump's `fileFilters` in renovate.json all use it;
 * scripts/typescript-tooling.test.ts fails when one of them drifts.
 */
export const OXFMT_GLOB = '**/*.{js,mjs,ts,md,yml,yaml}';
