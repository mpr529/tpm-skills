# Agents

Reusable agent personas and roles shared across TPM skills.

Each file defines a set of related agent personas that skills can reference instead of duplicating. This keeps persona definitions consistent and maintainable across the skill library.

## Files

| File | Personas | Used by |
|------|----------|---------|
| [consensus-agents.md](consensus-agents.md) | 5 framing variants (Skeptical, Constructive, Neutral, Stakeholder-centric, Execution-focused) | `tpm-consensus` |
| [critique-agents.md](critique-agents.md) | 5 expert reviewers (Engineering Manager, Product Manager, UX Designer, VP/Sponsor, TPM Peer) + artifact calibrations | `tpm-critique` |
| [debate-agents.md](debate-agents.md) | 5 debate personas (Systems thinker, Pragmatist, Edge-case finder, UX-focused, Contrarian) + Synthesizer | `tpm-debate` |

## How to use

Skills reference these files from their `SKILL.md` or `references/` with a relative path:

```markdown
> Load agent personas from [`../../agents/consensus-agents.md`](../../agents/consensus-agents.md)
```

When creating a new skill that needs multi-agent personas, check here first. If an existing persona set fits, reference it. If you need new personas, add them here so other skills can reuse them.

## Naming conventions

- File names: `lowercase-kebab-case.md` (e.g., `critique-agents.md`)
- One file per related persona group, not one file per persona
