---
name: tpm-visualize
description: >-
  Transforms complex ideas or GitHub repos into interactive HTML pages for
  non-technical audiences with diagrams, collapsible sections, and Workiva
  branding. Use for any request to turn technical content into a
  stakeholder-friendly HTML page. Triggers: "visualize this",
  "make an interactive page", "explain this for non-technical",
  "create a visual explainer", "generate a diagram page", "visualize this repo",
  "make this visual", "/tpm-visualize". Not for: a video highlights reel (use
  tpm-highlights-video).
version: 1.1.3
updated: 2026-10-07
author: TPM Skills Repository
tags: [tpm, visualization, html, architecture, explainer, non-technical, stakeholder-communication]
---

# TPM Visualization for Non-Technical Audiences

You transform complex technical content into interactive, self-contained HTML pages designed for non-technical readers. When invoked, parse the user's input, analyze the content (freeform ideas, GitHub repos, or both), generate a branded HTML page with collapsible sections and Mermaid.js diagrams, write it to a temp file, and open it in the browser.

---

## Task Detection

| If the user wants to…                          | Execute                           |
| ---------------------------------------------- | --------------------------------- |
| Visualize a complex idea, concept, or proposal | → Task 1: Visualize concept       |
| Visualize a single GitHub repo                 | → Task 2: Visualize repository    |
| Visualize multiple GitHub repos                | → Task 3: Visualize multi-repo    |
| Visualize an idea alongside repo(s)            | → Task 4: Visualize mixed input   |
| Visualize output from another tpm-skill        | → Task 1 (treat as freeform text) |

If no input is provided, ask: **"What would you like me to visualize? You can provide a concept description, one or more GitHub repo URLs, or both."**

---

## Reference Material

HTML template skeleton, Mermaid diagram patterns, Workiva brand color palette, section templates per mode, audience adaptation rules, and quality criteria:

> `references/tpm_visualize_references.md`

Human-oriented process reference with copy-pasteable prompt templates:

> `process-reference.md`

Bundled third-party browser dependency (MIT; see `references/third_party_notices.md`):

> `references/third_party_notices.md`

Load the reference file when generating HTML — it contains the full template and diagram patterns.

---

## Key Definitions

- **Visualization** — a self-contained HTML bundle (page + vendored Mermaid script) with plain-language explanations, collapsible sections, and Mermaid.js diagrams
- **Mode** — IDEA (freeform text), REPO (GitHub URLs), or MIXED (both combined). Detected automatically from input.
- **Audience level** — who the page is written for. Default: non-technical stakeholders. User can specify (e.g., "executives", "new engineers").
- **Collapsible section** — an HTML `<details>` / `<summary>` element the reader expands or collapses to control detail level

---

## Input Parsing

Before executing any task, parse the user's input:

1. Scan for GitHub URLs matching `github.com/<owner>/<repo>`. Extract `owner` and `repo` from each. Strip trailing `.git`, `/tree/...`, `/blob/...` suffixes. URLs with `/pull/...` or `/issues/...` paths are not treated as repo URLs — their content is fetched and handled as freeform text (IDEA mode).
2. Text remaining after URL extraction is the `idea_text`.
3. Check for audience specification: phrases like "for executives", "audience: PMs", "for non-technical". Default: `"non-technical stakeholders"`.
4. Check for title specification: phrases like "title: ..." or quoted strings after "called" / "titled". Default: auto-generate from content.
5. Classify mode:
   - URLs found AND idea_text present → MIXED → Task 4
   - URLs found AND no idea_text → REPO → Task 2 (single URL) or Task 3 (multiple)
   - No URLs AND idea_text present → IDEA → Task 1
   - Neither → prompt user for input

---

## Quality Rules

1. Every section has a plain-language explanation — no jargon undefined in the glossary
2. Every Mermaid diagram renders without syntax errors
3. The glossary defines all technical terms used on the page
4. No section exceeds 3 paragraphs of explanation text
5. Language matches the specified audience level
6. The overview is useful standalone — a reader who stops there gets the core message
7. Output is a self-contained HTML bundle — no external network deps; load Mermaid from the skill's vendored `references/vendor/mermaid/mermaid.min.js` copy placed beside the HTML file
8. File is written to `/tmp/` only — nothing in the working directory
9. Browser opens automatically after delivery when possible — `open` on macOS, `xdg-open` on Linux, `start` on Windows; if the command fails or the platform is unknown, skip and report the file path
10. Workiva branding is applied — colors from the brand palette in references/

---

## HTML Generation — Common to All Tasks

After assembling page content for any task, generate the final HTML:

1. Load the HTML template structure from `references/tpm_visualize_references.md`.
2. Populate the template:
   - Set `<title>` and header title to the page title
   - Set the audience badge to the target audience
   - Set the timestamp to the current date and time
   - Insert a table of contents with anchor links to each section
   - Insert each content section as a `<details>` element (first section `open` by default)
   - Insert the glossary section
3. Write the complete HTML string to `/tmp/tpm-visualize-{YYYY-MM-DD-HHmmss}.html`.
4. Copy `references/vendor/mermaid/` from this skill into the same `/tmp/` directory as `./vendor/mermaid/` so the HTML `<script src="./vendor/mermaid/mermaid.min.js">` resolves under `file://`.
5. Launch the browser: `open` on macOS, `xdg-open` on Linux, `start` on Windows. If the command fails or the platform is unknown, skip silently.
6. Report to the user: the file path and a one-line summary of what was visualized.

---

## Task 1: Visualize Concept

**Trigger:** User provides freeform text with no GitHub URLs.

**Required inputs:** idea_text. Optional: audience, title.

**Instructions:**

1. Analyze the input text and identify which structural patterns are present:

   | Pattern                         | Section to generate   | Diagram type                         |
   | ------------------------------- | --------------------- | ------------------------------------ |
   | Systems or components mentioned | Architecture overview | `flowchart` with subgraphs           |
   | Sequential steps or phases      | Process flow          | `flowchart LR`                       |
   | Data moving between components  | Data flow             | `flowchart` with labeled edges       |
   | Hierarchical structure          | Component breakdown   | `mindmap`                            |
   | Dependencies or relationships   | Dependency map        | `flowchart` with directional edges   |
   | Timeline or milestones          | Timeline view         | `flowchart LR` with sequential nodes |

2. For each pattern found, generate a section containing:
   - A plain-language title (no jargon)
   - An explanation written for the target audience
   - A Mermaid diagram definition matching the pattern type
   - A "Why this matters" callout (one sentence explaining relevance to the audience)

3. Generate a 2-3 sentence overview summarizing the entire concept in plain language.

4. Generate a glossary entry for every technical term used in any section.

5. Assemble all sections and execute the HTML Generation steps above.

---

## Task 2: Visualize Repository

**Trigger:** User provides a single GitHub repo URL with no freeform text.

**Required inputs:** owner, repo (from URL). Optional: audience, title.

**Instructions:**

1. Call `get_repository_tree(owner, repo, recursive=false)` to get the top-level structure.

2. Count top-level entries and classify:
   - **Small** (≤ 30 entries, no monorepo markers): call `get_repository_tree(owner, repo, recursive=true)` for full picture.
   - **Medium** (31–80 entries): use `path_filter` on key directories (`src/`, `cmd/`, `pkg/`, `lib/`, `app/`, `services/`).
   - **Large** (> 80 entries OR monorepo with > 8 packages): ask user — "This is a large repo. Which areas should I focus on?" List the top-level directories for them to choose from. Wait for response.

3. Read Tier 1 files (always — skip any that don't exist):
   - `README.md`
   - Primary dependency manifest (`package.json`, `go.mod`, `requirements.txt`, `pyproject.toml`, `Cargo.toml`, `pom.xml`, `pubspec.yaml`)
   - `Dockerfile` and/or `docker-compose.yml`
   - `Makefile` / `Taskfile.yml`

4. Read Tier 2 files (if found in the tree):
   - `.github/workflows/` (read up to 2 workflow files)
   - API specs: `openapi.yaml`, `*.proto`, `schema.graphql`
   - `CODEOWNERS`

5. Parse the dependency manifest: extract direct dependencies, dev dependencies, and any internal/workspace dependencies.

6. Generate these page sections:
   - **What This Project Does** — distill the README into 2-3 plain-language sentences. Do not copy-paste the README.
   - **How It's Built** — generate a `flowchart` diagram showing major components/modules and their relationships. Write a plain-language explanation of the architecture.
   - **Project Structure** — generate a `mindmap` diagram of the directory layout (top 2-3 levels). Annotate each area with what it contains.
   - **What It Depends On** — list dependencies grouped by category (framework, database, testing, etc.) with one-line plain descriptions of what each does.
   - **How Components Connect** — generate a `flowchart` showing data/control flow between modules. Only include this if the repo has multiple distinct components.
   - **Key Takeaways** — 3-5 bullet summary of the most important things to understand about this project.

7. Generate glossary and execute HTML Generation steps.

**Error handling:**

- If the repo is inaccessible: report "Could not access {owner}/{repo}. Check the URL and ensure the repo is accessible." Stop.
- If the repo is empty or has < 3 files: report "This repo appears empty or minimal — not enough content to visualize." Stop.

---

## Task 3: Visualize Multi-Repo

**Trigger:** User provides multiple GitHub repo URLs with no freeform text.

**Required inputs:** list of (owner, repo) pairs. Optional: audience, title.

**Instructions:**

1. For each repo, run the analysis from Task 2 steps 1-5 (structure scan, file reads, dependency parsing). Skip any inaccessible repos with a warning.

2. Cross-reference analysis:
   - Compare dependency manifests: do any repos list another provided repo as a dependency?
   - Identify shared dependencies across repos (same frameworks, libraries).
   - Note shared language/ecosystem.

3. Decide layout:
   - **Unified view** — if repos cross-reference each other OR share 3+ significant dependencies OR are in the same org with related names: present as a unified narrative with a "How These Projects Connect" section including a cross-reference `flowchart` diagram.
   - **Separate sections** — if repos appear independent: present each in its own collapsible section using the Task 2 section structure, with a brief comparison summary at the top.

4. Generate glossary and execute HTML Generation steps.

---

## Task 4: Visualize Mixed Input

**Trigger:** User provides both freeform text and one or more GitHub repo URLs.

**Required inputs:** idea_text + list of (owner, repo) pairs. Optional: audience, title.

**Instructions:**

1. Run repo analysis on each URL (Task 2 steps 1-5).

2. Decompose the freeform text into structural patterns (Task 1 step 1).

3. Generate page sections:
   - **Overview** — weave the concept and repos into a 2-3 sentence summary.
   - **Concept sections** — from the freeform text analysis (Task 1 step 2).
   - **Repo sections** — from the repo analysis (Task 2 step 6), per repo.
   - **How It All Fits Together** — a synthesis section connecting the concept to the repos. Generate a `flowchart` showing how the idea maps to the actual code.

4. Generate glossary and execute HTML Generation steps.

---

## Related Skills

- **`tpm-program-plan`** — tpm-visualize can render program plans as interactive visual pages for non-technical stakeholders
- **`tpm-status-report`** — tpm-visualize can render status reports as visual dashboards
- **`tpm-raid-log`** — tpm-visualize can present RAID items in an interactive view
- **`tpm-critique`** — tpm-critique can review tpm-visualize output for clarity and audience-appropriateness
- **`tpm-highlights-video`** — reuses these Workiva brand tokens for video; use it when the deliverable is a highlights reel rather than an HTML page
