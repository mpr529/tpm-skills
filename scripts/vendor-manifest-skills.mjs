/**
 * Skills that commit vendored npm artifacts with vendor-manifest.json sha256 pins.
 * Add an entry here when a skill vendors browser/runtime bundles under references/vendor/.
 * `scripts/renovate-config.test.mjs` requires a matching renovate.json packageRule,
 * package.json rebuild script, and renovate.yaml allowed-command for each entry.
 */

/**
 * @typedef {{
 *   skill: string,
 *   vendorScript: string,
 *   rebuildCommand: string,
 *   vendorRoot: string,
 *   matchPackageNames: string[],
 *   gitDiffPaths: string[],
 * }} VendorSkillEntry
 */

/** @type {VendorSkillEntry[]} */
export const VENDOR_MANIFEST_SKILLS = [
  {
    skill: 'tpm-visualize',
    vendorScript: 'scripts/vendor-tpm-visualize-mermaid.mjs',
    rebuildCommand: 'pnpm run vendor:tpm-visualize-mermaid',
    vendorRoot: 'references/vendor',
    matchPackageNames: ['mermaid'],
    gitDiffPaths: [
      'skills/tpm-visualize/vendor-manifest.json',
      'skills/tpm-visualize/references/vendor',
      'skills/tpm-visualize/references/third_party_notices.md',
    ],
  },
  {
    skill: 'tpm-initiative-report',
    vendorScript: 'scripts/vendor-tpm-initiative-report-pptxgenjs.mjs',
    rebuildCommand: 'pnpm run vendor:tpm-initiative-report-pptxgenjs',
    vendorRoot: 'references/vendor',
    matchPackageNames: ['pptxgenjs'],
    gitDiffPaths: [
      'skills/tpm-initiative-report/vendor-manifest.json',
      'skills/tpm-initiative-report/references/vendor',
      'skills/tpm-initiative-report/references/third_party_notices.md',
    ],
  },
];
