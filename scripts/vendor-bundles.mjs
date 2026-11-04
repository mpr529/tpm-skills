/**
 * Vendored npm bundles that skills commit with vendor-manifest.json sha256 pins.
 *
 * One entry per bundle script. A bundle can ship into several skills, so each skill
 * stays self-contained (no skill reads another skill's folder at run time).
 * `pnpm run vendor` runs every bundle script; `pnpm run check:vendor` rebuilds and
 * fails on drift. `scripts/renovate-config.test.mjs` keeps renovate.json in step.
 */

export const VENDOR_COMMAND = 'pnpm run vendor';

/**
 * @typedef {{ skill: string, extraPaths?: string[] }} VendorTarget
 * @typedef {{
 *   bundle: string,
 *   vendorScript: string,
 *   matchPackageNames: string[],
 *   targets: VendorTarget[],
 * }} VendorBundle
 */

/** @type {VendorBundle[]} */
export const VENDOR_BUNDLES = [
  {
    bundle: 'pptxgenjs',
    vendorScript: 'scripts/vendor-pptxgenjs.mjs',
    matchPackageNames: ['pptxgenjs'],
    targets: [
      { skill: 'tpm-initiative-report' },
      { skill: 'tpm-initiative-review' },
      { skill: 'tpm-sprint-review-slide' },
      { skill: 'tpm-generate-frameworks-initiative-review' },
    ],
  },
  {
    bundle: 'gsap',
    vendorScript: 'scripts/vendor-gsap.mjs',
    matchPackageNames: ['gsap', '@fontsource/source-sans-3'],
    targets: [
      {
        skill: 'tpm-highlights-video',
        extraPaths: [
          'references/brand/fonts/source-sans-3-latin-400-normal.woff2',
          'references/brand/fonts/source-sans-3-latin-600-normal.woff2',
          'references/brand/fonts/source-sans-3-latin-900-normal.woff2',
          'references/brand/fonts/OFL.txt',
        ],
      },
    ],
  },
];

/** Every vendored skill, with the bundle that writes it. */
export function vendorTargets() {
  return VENDOR_BUNDLES.flatMap(({ bundle, targets }) =>
    targets.map((target) => ({ bundle, ...target }))
  );
}

/**
 * Repo-relative paths a bundle rebuild may change for one skill: its vendor files, manifest,
 * notices, and the SKILL.md / process-reference.md that a version bump touches.
 * @param {VendorTarget} target
 */
export function targetPaths({ skill, extraPaths = [] }) {
  const root = `skills/${skill}`;
  return [
    `${root}/vendor-manifest.json`,
    `${root}/references/vendor`,
    ...extraPaths.map((path) => `${root}/${path}`),
    `${root}/references/third_party_notices.md`,
    `${root}/SKILL.md`,
    `${root}/process-reference.md`,
  ];
}
