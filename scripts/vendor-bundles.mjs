export const VENDOR_COMMAND = 'pnpm run vendor';

export const VENDOR_BUNDLES = [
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

export function vendorTargets() {
  return VENDOR_BUNDLES.flatMap(({ bundle, targets }) =>
    targets.map((target) => ({ bundle, ...target }))
  );
}

export function targetPaths({ skill, extraPaths = [] }) {
  const root = `skills/${skill}`;
  return [
    `${root}/vendor-manifest.json`,
    `${root}/references/vendor`,
    ...extraPaths.map((path) => `${root}/${path}`),
    `${root}/references/third_party_notices.md`,
    `${root}/SKILL.md`,
    `${root}/references/process-reference.md`,
  ];
}
