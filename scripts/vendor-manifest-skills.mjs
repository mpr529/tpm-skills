/**
 * Skills that commit vendored npm artifacts with vendor-manifest.json sha256 pins.
 * Add an entry here when a skill vendors browser/runtime bundles under references/vendor/.
 */

/** @typedef {{ skill: string, vendorScript: string, rebuildCommand: string, vendorRoot: string, gitDiffPaths: string[] }} VendorSkillEntry */

/** @type {VendorSkillEntry[]} */
export const VENDOR_MANIFEST_SKILLS = [
  {
    skill: 'tpm-visualize',
    vendorScript: 'scripts/vendor-tpm-visualize-mermaid.mjs',
    rebuildCommand: 'pnpm run vendor:tpm-visualize-mermaid',
    vendorRoot: 'references/vendor',
    gitDiffPaths: [
      'skills/tpm-visualize/vendor-manifest.json',
      'skills/tpm-visualize/references/vendor',
      'skills/tpm-visualize/references/third_party_notices.md',
    ],
  },
];

/** @returns {string[]} */
export function listVendorSkillIds() {
  return VENDOR_MANIFEST_SKILLS.map((entry) => entry.skill);
}

/** @param {string} skill @returns {VendorSkillEntry | undefined} */
export function getVendorSkill(skill) {
  return VENDOR_MANIFEST_SKILLS.find((entry) => entry.skill === skill);
}
