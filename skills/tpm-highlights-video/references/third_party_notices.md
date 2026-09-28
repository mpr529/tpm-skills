# Third-party notices

`tpm-highlights-video` ships these files so a render never touches the network.

| Bundled file                                                            | Upstream                                                                                                  | Version | Licence                                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------- |
| `references/vendor/gsap.min.js`                                         | [`gsap`](https://gsap.com) on npm                                                                         | 3.15.0  | GSAP Standard License ([gsap.com/standard-license](https://gsap.com/standard-license)) |
| `references/brand/fonts/source-sans-3-latin-{400,600,900}-normal.woff2` | [`@fontsource/source-sans-3`](https://fontsource.org/fonts/source-sans-3) on npm (Source Sans 3 by Adobe) | 5.3.0   | SIL Open Font License 1.1 ([`brand/fonts/OFL.txt`](brand/fonts/OFL.txt))               |

HyperFrames itself is not bundled. The assembler runs a pinned version through
`npx` (`HYPERFRAMES_VERSION` in [`assemble.py`](assemble.py)).

To update GSAP or the fonts, copy the new files from the npm packages over these,
update the versions above, and re-run the render tests.
