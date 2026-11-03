# Third-party notices

`tpm-highlights-video` ships these files so a render never touches the network.

| Bundled file                                                            | Upstream                                                                                                  | Version | Licence                                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------- |
| `references/vendor/gsap.min.js`                                         | [`gsap`](https://gsap.com) on npm                                                                         | 3.15.0  | GSAP Standard License ([gsap.com/standard-license](https://gsap.com/standard-license)) |
| `references/brand/fonts/source-sans-3-latin-{400,600,900}-normal.woff2` | [`@fontsource/source-sans-3`](https://fontsource.org/fonts/source-sans-3) on npm (Source Sans 3 by Adobe) | 5.3.1   | SIL Open Font License 1.1 ([`brand/fonts/OFL.txt`](brand/fonts/OFL.txt))               |

HyperFrames itself is not bundled. The assembler runs a pinned version through
`npx` (`HYPERFRAMES_VERSION` in [`scripts/assemble.py`](../scripts/assemble.py)).

These files are copied from the pinned root `package.json` devDependencies and
checked against `vendor-manifest.json` by `pnpm run check:vendor`. Regenerate
them after `gsap` or `@fontsource/source-sans-3` bumps:
`pnpm run vendor -- gsap` (Renovate runs this automatically),
then re-run the render tests.
