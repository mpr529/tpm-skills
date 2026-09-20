# Third-party notices

`tpm-visualize` ships a vendored browser bundle of [Mermaid](https://github.com/mermaid-js/mermaid) for offline HTML rendering.

| Bundled file                               | Upstream package | Version |
| ------------------------------------------ | ---------------- | ------- |
| `references/vendor/mermaid/mermaid.min.js` | `mermaid` on npm | 12.0.0  |

Mermaid is licensed under the **MIT License**. Copyright (c) Mermaid contributors.

Regenerate this bundle after `mermaid` bumps: `pnpm run vendor:tpm-visualize-mermaid` (Renovate runs this automatically).
