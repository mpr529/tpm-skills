# SKILL: Technical Visualization for Non-Technical Audiences

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.1.4
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Advanced
**AI-boost type:** Visualization · Synthesis · Stakeholder communication

---

## Purpose

Technical program managers routinely need to explain complex systems, architectures, and codebases to stakeholders who don't read code. This skill transforms complex ideas, GitHub repositories, or both into interactive HTML bundles designed for non-technical audiences. The output is an HTML file plus the skill's vendored Mermaid script copied beside it under `/tmp/` — collapsible sections, embedded diagrams, plain-language explanations, and an auto-generated glossary, branded with Workiva colors and ready to share. It opens automatically in the browser when the platform supports it.

---

## When to use this skill

- When preparing to explain a system architecture or technical concept to a non-technical audience (PMs, designers, executives, legal, marketing)
- When onboarding a new stakeholder to a codebase or set of repositories
- When a program plan, status report, or RAID log needs to be shared in a more visual, accessible format
- When comparing or explaining the relationship between multiple repositories
- When a technical proposal or design doc needs a "translation layer" for broader distribution
- When someone asks "what does this project actually do?"

---

## Definitions

For term definitions (Visualization, IDEA/REPO/MIXED modes, Audience level, Collapsible section), see `SKILL.md` § Key Definitions.

---

## Input Types

The skill accepts three types of input, which can be combined:

| Input type                 | What to provide                                                               | Example                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Complex idea**           | Any freeform text describing a system, process, proposal, or concept          | "Our authentication service uses OAuth2 with JWT tokens, backed by Redis for session storage and PostgreSQL for user data..." |
| **GitHub repo URL**        | One or more `github.com/<owner>/<repo>` URLs                                  | `github.com/Workiva/tpm-skills`                                                                                               |
| **Other tpm-skill output** | Paste the output from tpm-status-report, tpm-program-plan, tpm-raid-log, etc. | A weekly status report with RAG dashboard                                                                                     |

If both text and URLs are provided, the skill combines them into a single visualization.

---

## Output Structure

Every generated page includes: a branded header with audience badge, a table of contents, a plain-language overview, collapsible content sections with Mermaid diagrams, an auto-generated glossary, and a footer.

The content sections vary by mode — IDEA mode generates concept breakdowns, REPO mode generates architecture and structure sections, MIXED mode combines both. For the full section templates and HTML structure, see `references/tpm_visualize_references.md` § Section Templates by Mode.

---

## Quality Checklist (Before Sharing)

For the full 10-point quality ruleset, see `SKILL.md` § Quality Rules.

Before sharing a generated page with stakeholders, open it in a browser and verify:

1. **Overview makes sense cold** — read it as if you've never seen the concept. Does a non-technical reader get the core message?
2. **Collapsible sections work** — click every section to confirm expand/collapse behaves correctly
3. **Diagrams render** — no Mermaid error boxes visible; every diagram displays a chart
4. **No undefined jargon** — scan for any term a non-technical reader would need defined and confirm it's in the glossary
5. **Audience calibration** — does the language match who you're sending it to? Executives don't need implementation details; new engineers do

---

## AI Usage Guide

### 1. Visualize a complex idea or concept

**When:** You need to explain a technical concept, architecture, or proposal to a non-technical audience.

**Prompt template:**

```
You are a technical program manager creating a visual explainer for a non-technical
audience. Transform the concept below into an interactive HTML page.

Requirements:
- HTML bundle in /tmp/: write `tpm-visualize-*.html` and copy `references/vendor/mermaid/` beside it as `./vendor/mermaid/` (no CDN)
- Workiva branding
- Collapsible sections for each major concept
- Mermaid.js diagrams where they help explain (architecture, flows, hierarchies)
- Plain-language explanations — avoid jargon or define it in a glossary
- "Why this matters" callout boxes for key concepts
- Save to /tmp/ and open in browser when the platform supports it

Target audience: [audience — e.g., "executives", "PMs and designers", or "non-technical stakeholders"]
Page title: [optional title]

Concept to visualize:
[PASTE YOUR CONCEPT, ARCHITECTURE DESCRIPTION, OR PROPOSAL HERE]
```

### 2. Visualize a GitHub repository

**When:** You need to explain what a codebase does and how it's structured to someone who doesn't read code.

**Prompt template:**

```
You are a technical program manager creating a visual explainer for a non-technical
audience. Analyze the GitHub repository below and produce an interactive HTML page
that explains its purpose, architecture, structure, and dependencies in plain language.

Requirements:
- HTML bundle in /tmp/: write `tpm-visualize-*.html` and copy `references/vendor/mermaid/` beside it as `./vendor/mermaid/` (no CDN)
- Workiva branding
- Sections: What This Project Does, How It's Built, Project Structure, What It
  Depends On, How Components Connect, Key Takeaways
- Mermaid.js diagrams for architecture and dependency graphs
- Collapsible sections so the reader can control detail level
- Auto-generated glossary of technical terms
- Save to /tmp/ and open in browser when the platform supports it

Target audience: [audience — e.g., "executives", "PMs and designers", or "non-technical stakeholders"]

Repository to visualize: [PASTE github.com/owner/repo URL]
```

### 3. Visualize multiple repositories

**When:** You need to explain how multiple codebases relate to each other.

**Prompt template:**

```
You are a technical program manager creating a visual explainer for a non-technical
audience. Analyze the GitHub repositories below and produce an interactive HTML page
that explains each repo and how they relate to each other.

Requirements:
- HTML bundle in /tmp/: write `tpm-visualize-*.html` and copy `references/vendor/mermaid/` beside it as `./vendor/mermaid/` (no CDN)
- Workiva branding
- If repos are related (shared dependencies, cross-references): unified narrative
  with a "How These Projects Connect" section
- If repos are independent: separate collapsible sections per repo
- Mermaid.js diagrams for architecture and cross-repo relationships
- Auto-generated glossary
- Save to /tmp/ and open in browser when the platform supports it

Target audience: [audience]

Repositories to visualize:
[PASTE github.com/owner/repo URLs, one per line]
```

### 4. Visualize with a specific audience in mind

**When:** You know exactly who will read this and want the language and detail level calibrated.

**Prompt template:**

```
You are a technical program manager creating a visual explainer tailored to a specific
audience. The readers are [AUDIENCE DESCRIPTION — e.g., "C-suite executives who have
5 minutes and care about business impact, not implementation details"].

Transform the input below into an interactive HTML page calibrated for that audience:
- Vocabulary and detail level appropriate for [AUDIENCE]
- Emphasize [what matters to this audience — e.g., "business impact and strategic
  alignment" for execs, "user experience implications" for designers]
- Collapsible sections so readers can optionally drill deeper
- Mermaid.js diagrams where they help
- HTML bundle in /tmp/ with vendored Mermaid copied beside the HTML file
- Save to /tmp/ and open in browser when the platform supports it

Input to visualize:
[PASTE CONCEPT, REPO URL(S), OR BOTH]
```

### 5. Visualize output from another tpm-skill

**When:** You want to turn a program plan, status report, or RAID log into a visual, shareable page.

**Prompt template:**

```
You are a technical program manager creating a visual, shareable version of a TPM
artifact for non-technical stakeholders.

Transform the artifact below into an interactive HTML page:
- Preserve all key information but present it visually
- Use diagrams for timelines, dependencies, or status dashboards where appropriate
- Collapsible sections for detail
- Plain language — translate any TPM-specific terminology
- Workiva branding; HTML bundle in /tmp/ with vendored Mermaid copied beside the HTML file; open in browser when supported

Artifact type: [status report / program plan / RAID log / other]
Target audience: [audience]

Artifact to visualize:
[PASTE THE TPM ARTIFACT OUTPUT]
```

---

## Troubleshooting

For the full failure modes table with detailed corrective actions, see `references/tpm_visualize_references.md` § Common Failure Modes.

Quick fixes for the most common issues:

- **Diagrams show error boxes** — confirm `./vendor/mermaid/mermaid.min.js` was copied beside the HTML file in `/tmp/`; re-run if needed
- **Page feels too technical** — re-invoke with an explicit audience, e.g., "for executives" or "for non-technical stakeholders"
- **Missing context for a repo** — provide a one-sentence description alongside the URL so the skill has context beyond what the README provides
- **Page is too long** — ask the skill to focus on fewer aspects, or specify "keep it to 3-4 sections"
- **Large repo times out** — provide specific directories or areas to focus on rather than the full repo URL

---

## Related Skills

- **tpm-highlights-video** — reuses these Workiva brand tokens for video; use it when the deliverable is a highlights reel rather than an HTML page

For the full list of related skills and integration descriptions, see `SKILL.md` § Related Skills.

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                    |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.4   | 2026-10-20 | TPM Skills Repository | Vendor mermaid 12.2.0.                                                                                                                                                                                     |
| 1.1.3   | 2026-10-07 | TPM Skills Repository | Vendor mermaid 12.1.0.                                                                                                                                                                                     |
| 1.1.2   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                           |
| 1.1.1   | 2026-09-29 | TPM Skills Repository | Triggers are quoted phrases and include `/tpm-visualize`; a Not for: line sends video reels to tpm-highlights-video. Changelog history recovered from git                                                  |
| 1.1.0   | 2026-09-20 | TPM Skills Repository | Mermaid is vendored under `references/vendor/mermaid/` and copied beside the HTML file instead of loading from a CDN; third-party notices added; the browser opens on macOS, Linux, or Windows when it can |
| 1.0.1   | 2026-09-10 | TPM Skills Repository | Related skill: tpm-highlights-video                                                                                                                                                                        |
| 1.0.0   | 2026-05-02 | TPM Skills Repository | Initial version: turn ideas or GitHub repos into branded interactive HTML pages with collapsible sections and Mermaid diagrams                                                                             |
