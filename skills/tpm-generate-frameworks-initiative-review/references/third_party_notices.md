# Third-party notices

`tpm-generate-frameworks-initiative-review` ships vendored Node copies of PptxGenJS and JSZip so `scripts/generate.js` runs from an installed skill folder without `NODE_PATH`.

| Bundled file                                 | Upstream package                      | Version |
| -------------------------------------------- | ------------------------------------- | ------- |
| `references/vendor/pptxgenjs/pptxgen.cjs.js` | `pptxgenjs` on npm                    | 4.0.1   |
| `references/vendor/pptxgenjs/jszip.min.js`   | `jszip` on npm (PptxGenJS dependency) | 3.10.2  |

PptxGenJS is licensed under the **MIT License**. Copyright (c) Brent Ely.

JSZip is licensed under **MIT OR GPL-3.0-or-later**; this vendor copy is used under the MIT License. Copyright (c) Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso.

Regenerate these bundles after `pptxgenjs` bumps: `pnpm run vendor -- pptxgenjs` (Renovate runs this automatically).
