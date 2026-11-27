export const VENDOR_COMMAND = 'pnpm run vendor';

export interface VendorTarget {
  skill: string;
  extraPaths?: string[];
}

export interface VendorBundle {
  bundle: string;
  vendorScript: string;
  matchPackageNames: string[];
  targets: VendorTarget[];
}

export const VENDOR_BUNDLES: VendorBundle[] = [
  {
    bundle: 'gsap',
    vendorScript: 'scripts/vendor-gsap.ts',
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

export function vendorTargets(): (VendorTarget & { bundle: string })[] {
  return VENDOR_BUNDLES.flatMap(({ bundle, targets }) =>
    targets.map((target) => ({ bundle, ...target }))
  );
}

export function targetPaths({ skill, extraPaths = [] }: VendorTarget): string[] {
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
