# TPM Visualization — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and [`../process-reference.md`](../process-reference.md).

Load this file when generating HTML pages. It contains the complete HTML template, Workiva brand colors, Mermaid diagram patterns, section templates, audience adaptation rules, and quality criteria.

## Contents

- HTML Template Skeleton
- Workiva Brand Color Palette
- Mermaid Diagram Patterns
- Mermaid Syntax Guidelines
- Audience Adaptation Rules
- Section Templates by Mode
- Dependency Manifest Detection
- Large Repo Detection
- File Delivery
- Common Failure Modes

---

## HTML Template Skeleton

Use this as the base structure for every generated page. Replace placeholders (`{{...}}`) with generated content.

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{PAGE_TITLE}}</title>
  <style>
    :root {
      /* Workiva Brand Colors — Official (from Figma design tokens) */
      --wk-green: #66CC66;          /* Zesty Neue — primary accent */
      --wk-green-mid: #85DD85;      /* Ectoplasm */
      --wk-green-light: #C0F3A7;    /* Morning Dew */
      --wk-text: #333333;           /* Steel — body text */
      --wk-bg: #FFFFFF;             /* Paper — primary background */
      --wk-warm: #FCF4E8;           /* Warm Light — callout backgrounds */
      --wk-link: #0074E8;           /* Link Blue */
      --wk-yellow: #FBAD17;         /* Presentation Yellow */
      --wk-purple: #8C4CBD;         /* Purple Mountain */
      --wk-blue-light: #C5E2FF;     /* Foggy */
      --wk-blue-mid: #7CBEFF;       /* Robin's Egg */
      --wk-yellow-light: #F9CB76;   /* Plastic Cheese */
      --wk-purple-light: #D5B1EB;   /* Lavendery */
      --wk-red: #FF6633;            /* Brick */
      --wk-peach: #FFCC99;          /* Just Peachy */
      --wk-border: #E0E0E0;
      --wk-bg-alt: #F8F9FA;
      --font-main: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      --max-width: 900px;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--font-main);
      color: var(--wk-text);
      background: var(--wk-bg);
      line-height: 1.6;
      padding: 0;
    }

    header {
      background: var(--wk-text);
      color: var(--wk-bg);
      padding: 2rem 2rem 1.5rem;
      text-align: center;
    }

    header .logo {
      font-size: 1.1rem;
      font-weight: 700;
      letter-spacing: 2px;
      color: var(--wk-green);
      margin-bottom: 0.75rem;
    }

    header h1 {
      font-size: 1.8rem;
      font-weight: 600;
      margin-bottom: 0.5rem;
      color: var(--wk-bg);
    }

    header .meta {
      font-size: 0.85rem;
      opacity: 0.8;
      display: flex;
      justify-content: center;
      gap: 1.5rem;
      flex-wrap: wrap;
    }

    header .audience-badge {
      background: var(--wk-green);
      color: var(--wk-text);
      padding: 0.15rem 0.6rem;
      border-radius: 12px;
      font-size: 0.8rem;
      font-weight: 600;
    }

    nav {
      max-width: var(--max-width);
      margin: 1.5rem auto;
      padding: 1rem 1.5rem;
      background: var(--wk-bg-alt);
      border-radius: 8px;
      border: 1px solid var(--wk-border);
    }

    nav h2 {
      font-size: 0.9rem;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: var(--wk-text);
      margin-bottom: 0.5rem;
      opacity: 0.7;
    }

    nav ul {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.5rem;
    }

    nav a {
      color: var(--wk-link);
      text-decoration: none;
      font-size: 0.9rem;
    }

    nav a:hover { text-decoration: underline; }

    main {
      max-width: var(--max-width);
      margin: 0 auto;
      padding: 0 1.5rem 3rem;
    }

    .overview {
      background: var(--wk-warm);
      border-left: 4px solid var(--wk-green);
      padding: 1.25rem 1.5rem;
      border-radius: 0 8px 8px 0;
      margin: 1.5rem 0;
      font-size: 1.05rem;
    }

    details {
      margin: 1rem 0;
      border: 1px solid var(--wk-border);
      border-radius: 8px;
      overflow: hidden;
    }

    summary {
      cursor: pointer;
      padding: 1rem 1.25rem;
      font-weight: 600;
      font-size: 1.1rem;
      background: var(--wk-bg-alt);
      border-bottom: 1px solid transparent;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    summary::marker { color: var(--wk-green); }

    details[open] > summary {
      border-bottom-color: var(--wk-border);
    }

    .section-content {
      padding: 1.25rem;
    }

    .section-content p {
      margin-bottom: 1rem;
    }

    .section-content ul, .section-content ol {
      margin: 0.5rem 0 1rem 1.5rem;
    }

    .section-content li { margin-bottom: 0.35rem; }

    .callout {
      background: var(--wk-warm);
      border-left: 3px solid var(--wk-yellow);
      padding: 0.75rem 1rem;
      border-radius: 0 6px 6px 0;
      margin: 1rem 0;
      font-size: 0.92rem;
    }

    .callout strong {
      color: var(--wk-text);
    }

    pre.mermaid {
      background: var(--wk-bg);
      text-align: center;
      padding: 1rem;
      margin: 1rem 0;
    }

    .diagram-caption {
      text-align: center;
      font-size: 0.85rem;
      color: #666;
      margin-top: -0.5rem;
      margin-bottom: 1rem;
      font-style: italic;
    }

    .dep-table {
      width: 100%;
      border-collapse: collapse;
      margin: 1rem 0;
    }

    .dep-table th {
      background: var(--wk-bg-alt);
      text-align: left;
      padding: 0.6rem 0.75rem;
      border-bottom: 2px solid var(--wk-border);
      font-size: 0.85rem;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .dep-table td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--wk-border);
      font-size: 0.9rem;
    }

    .dep-table tr:last-child td { border-bottom: none; }

    .glossary {
      margin-top: 2rem;
      padding-top: 1.5rem;
      border-top: 2px solid var(--wk-border);
    }

    .glossary h2 {
      font-size: 1.2rem;
      margin-bottom: 1rem;
    }

    .glossary dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.4rem 1.5rem;
    }

    .glossary dt {
      font-weight: 600;
      color: var(--wk-text);
    }

    .glossary dd {
      color: #555;
      margin: 0;
    }

    footer {
      max-width: var(--max-width);
      margin: 0 auto;
      padding: 1.5rem;
      text-align: center;
      font-size: 0.8rem;
      color: #999;
      border-top: 1px solid var(--wk-border);
    }

    @media print {
      header { background: white; color: var(--wk-text); }
      header .logo { color: var(--wk-green); }
      header h1 { color: var(--wk-text); }
      details { border: 1px solid #ccc; }
      details[open] > summary { background: #f5f5f5; }
      nav { display: none; }
    }

    @media (max-width: 768px) {
      header h1 { font-size: 1.4rem; }
      .glossary dl { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header>
    <div class="logo">WORKIVA</div>
    <h1>{{PAGE_TITLE}}</h1>
    <div class="meta">
      <span class="audience-badge">{{AUDIENCE}}</span>
      <span>Generated {{TIMESTAMP}}</span>
    </div>
  </header>

  <nav>
    <h2>Contents</h2>
    <ul>
      {{TABLE_OF_CONTENTS}}
      <!-- Example: <li><a href="#overview">Overview</a></li> -->
    </ul>
  </nav>

  <main>
    <div class="overview" id="overview">
      {{OVERVIEW_TEXT}}
    </div>

    {{CONTENT_SECTIONS}}
    <!--
    Each section uses this structure:

    <details open>
      <summary>Section Title</summary>
      <div class="section-content">
        <p>Plain-language explanation.</p>
        <pre class="mermaid">
          flowchart LR
            A[Component] --> B[Component]
        </pre>
        <p class="diagram-caption">What this diagram shows</p>
        <div class="callout">
          <strong>Why this matters:</strong> One sentence on relevance.
        </div>
      </div>
    </details>
    -->

    <div class="glossary" id="glossary">
      <h2>Glossary</h2>
      <dl>
        {{GLOSSARY_ENTRIES}}
        <!-- Example: <dt>API</dt><dd>A way for software systems to talk to each other</dd> -->
      </dl>
    </div>
  </main>

  <footer>
    Generated by tpm-visualize | {{TIMESTAMP}} | Audience: {{AUDIENCE}}
  </footer>

  <script src="./vendor/mermaid/mermaid.min.js"></script>
  <script>
    mermaid.initialize({
      startOnLoad: true,
      theme: 'default',
      securityLevel: 'loose',
      flowchart: { htmlLabels: true, curve: 'basis' }
    });
  </script>
</body>
</html>
```

---

## Workiva Brand Color Palette

Official colors sourced from Workiva Figma design tokens.

### Primary Colors

| Token Name          | Hex       | CSS Variable  | Usage                                               |
| ------------------- | --------- | ------------- | --------------------------------------------------- |
| Warm Light          | `#FCF4E8` | `--wk-warm`   | Callout backgrounds, warm accents                   |
| Paper               | `#FFFFFF` | `--wk-bg`     | Primary background                                  |
| Steel               | `#333333` | `--wk-text`   | Body text, dark elements, header background         |
| Zesty Neue          | `#66CC66` | `--wk-green`  | Primary green accent, CTAs, markers, logo highlight |
| Link Blue           | `#0074E8` | `--wk-link`   | Links, interactive elements                         |
| Presentation Yellow | `#FBAD17` | `--wk-yellow` | Highlights, callout borders, attention              |
| Purple Mountain     | `#8C4CBD` | `--wk-purple` | Accent, diagram nodes                               |

### Secondary Colors

| Token Name     | Hex       | CSS Variable        | Usage                   |
| -------------- | --------- | ------------------- | ----------------------- |
| Morning Dew    | `#C0F3A7` | `--wk-green-light`  | Light green backgrounds |
| Ectoplasm      | `#85DD85` | `--wk-green-mid`    | Medium green            |
| Foggy          | `#C5E2FF` | `--wk-blue-light`   | Light blue backgrounds  |
| Robin's Egg    | `#7CBEFF` | `--wk-blue-mid`     | Medium blue             |
| Plastic Cheese | `#F9CB76` | `--wk-yellow-light` | Light yellow            |
| Cool Ranch     | `#F8BD4F` | —                   | Medium yellow           |
| Lavendery      | `#D5B1EB` | `--wk-purple-light` | Light purple            |
| Witch Cape     | `#9966CC` | —                   | Medium purple           |

### Tertiary Colors

| Token Name  | Hex       | CSS Variable | Usage                             |
| ----------- | --------- | ------------ | --------------------------------- |
| Brick       | `#FF6633` | `--wk-red`   | Warning, error, critical callouts |
| Salmon      | `#FF9966` | —            | Warm accent                       |
| Just Peachy | `#FFCC99` | `--wk-peach` | Warm background accent            |

### Recommended Usage in Generated Pages

- **Header background:** Steel `#333333` with Paper `#FFFFFF` text and Zesty Neue `#66CC66` logo
- **Section summary markers:** Zesty Neue `#66CC66`
- **Links:** Link Blue `#0074E8`
- **Callout backgrounds:** Warm Light `#FCF4E8` with Presentation Yellow `#FBAD17` left border
- **Overview block:** Warm Light `#FCF4E8` background with Zesty Neue `#66CC66` left border
- **Diagram node fills:** use Foggy `#C5E2FF`, Morning Dew `#C0F3A7`, Lavendery `#D5B1EB`, Plastic Cheese `#F9CB76` for different node types
- **Diagram edges:** Steel `#333333`

---

## Mermaid Diagram Patterns

Use these patterns as templates when generating diagrams. Replace placeholder content with actual analyzed data.

### Architecture Diagram (flowchart with subgraphs)

Best for: system architecture, service topology, component relationships.

```
flowchart TB
  subgraph Frontend["Frontend Layer"]
    UI[Web Application]
    Mobile[Mobile App]
  end
  subgraph Backend["Backend Services"]
    API[API Gateway]
    Auth[Auth Service]
    Data[Data Service]
  end
  subgraph Storage["Data Layer"]
    DB[(Database)]
    Cache[(Cache)]
  end
  UI --> API
  Mobile --> API
  API --> Auth
  API --> Data
  Data --> DB
  Data --> Cache

  style Frontend fill:#C5E2FF,stroke:#333
  style Backend fill:#C0F3A7,stroke:#333
  style Storage fill:#F9CB76,stroke:#333
```

### Dependency Graph

Best for: showing what a project depends on, tech stack visualization.

```
flowchart LR
  App[My Application] --> React[React]
  App --> Express[Express.js]
  Express --> PG[(PostgreSQL)]
  App --> Redis[(Redis Cache)]
  App --> S3[AWS S3]

  style App fill:#66CC66,stroke:#333,color:#333
  style React fill:#C5E2FF,stroke:#333
  style Express fill:#C5E2FF,stroke:#333
  style PG fill:#F9CB76,stroke:#333
  style Redis fill:#F9CB76,stroke:#333
  style S3 fill:#F9CB76,stroke:#333
```

### Directory Structure (mindmap)

Best for: project structure overview, file organization.

```
mindmap
  root((Project))
    src
      components
        UI widgets
      services
        Business logic
      utils
        Helpers
    tests
      Unit tests
      Integration tests
    config
      Environment settings
    docs
      Documentation
```

### Process Flow

Best for: sequential processes, pipelines, workflows.

```
flowchart LR
  A[Code Commit] --> B[Build]
  B --> C[Test]
  C --> D{Pass?}
  D -->|Yes| E[Deploy to Staging]
  D -->|No| F[Fix & Retry]
  F --> A
  E --> G[Manual Review]
  G --> H[Deploy to Production]

  style A fill:#C5E2FF,stroke:#333
  style H fill:#C0F3A7,stroke:#333
  style F fill:#FFCC99,stroke:#333
```

### Data Flow

Best for: showing how data moves through a system.

```
flowchart TB
  User[User Request] --> LB[Load Balancer]
  LB --> API1[API Server 1]
  LB --> API2[API Server 2]
  API1 --> Queue[Message Queue]
  API2 --> Queue
  Queue --> Worker[Background Worker]
  Worker --> DB[(Database)]
  Worker --> Notify[Notification Service]

  style User fill:#C5E2FF,stroke:#333
  style DB fill:#F9CB76,stroke:#333
  style Queue fill:#D5B1EB,stroke:#333
```

### Cross-Repo Relationship

Best for: showing how multiple repos connect.

```
flowchart TB
  subgraph RepoA["Repo A: Frontend App"]
    A1[React UI]
    A2[API Client]
  end
  subgraph RepoB["Repo B: Backend API"]
    B1[REST Endpoints]
    B2[Business Logic]
    B3[Data Access]
  end
  subgraph RepoC["Repo C: Shared Library"]
    C1[Auth Utils]
    C2[Type Definitions]
  end

  A2 -->|"HTTP calls"| B1
  A1 -->|"imports"| C2
  B1 -->|"imports"| C1
  B2 -->|"imports"| C1

  style RepoA fill:#C5E2FF,stroke:#333
  style RepoB fill:#C0F3A7,stroke:#333
  style RepoC fill:#F9CB76,stroke:#333
```

---

## Mermaid Syntax Guidelines

When generating diagrams, follow these rules to avoid rendering errors:

1. **Always declare direction** — start every flowchart with `flowchart TB`, `flowchart LR`, etc.
2. **Quote labels with special characters** — use `["Label with (parens)"]` not `[Label with (parens)]`
3. **No colons in node IDs** — use underscores or camelCase: `authService` not `auth:service`
4. **Limit nodes** — keep diagrams to 5-12 nodes. Use subgraphs for grouping if more are needed.
5. **Use subgraphs for layers** — group related components: Frontend, Backend, Storage, External.
6. **Style with brand colors** — apply `style` or `classDef` using Workiva palette hex values.
7. **Keep labels short** — 2-4 words per label. Move detail to the explanation text.
8. **Use shape semantics** — `[(Database)]` for cylinders (databases), `{Decision}` for diamonds (decisions), `[Process]` for rectangles (processes).
9. **No `direction` inside subgraphs** — `direction TB` / `direction LR` inside a subgraph causes rendering failures in many Mermaid versions. Only set direction at the top-level `flowchart` declaration.
10. **No `\n` in mindmap nodes** — mindmap diagrams do not support newline characters in node text. Use short single-line labels.
11. **Never use `securityLevel: 'sandbox'`** — sandbox mode renders diagrams in iframes which breaks many diagram types (mindmaps, nested subgraphs). Always use `'loose'`.
12. **Use bundled Mermaid 12** — load `./vendor/mermaid/mermaid.min.js` from the skill's vendored copy (version pinned in `vendor-manifest.json`); copy that folder beside generated HTML in `/tmp/`.

---

## Audience Adaptation Rules

Adjust language and detail based on the target audience:

### Non-Technical (default)

- **Vocabulary:** No jargon. Use analogies and plain language. "The database is like a filing cabinet" not "PostgreSQL RDBMS with ACID compliance."
- **Detail level:** What it does and why it matters. Never how it's implemented.
- **Diagrams:** High-level flows and relationships. No code-level detail.
- **Callouts:** Focus on "Why this matters to the business/team/customer."

### Executive

- **Vocabulary:** Business language. Impact, cost, timeline, risk.
- **Detail level:** Strategic framing only. One level of depth, no drill-down.
- **Diagrams:** Simplified — 3-5 nodes max. Big picture only.
- **Callouts:** Focus on "What this means for the business" and "What decision is needed."

### Product / Design

- **Vocabulary:** Can use "API", "backend", "frontend" without definition. No code-level terms.
- **Detail level:** How it affects the user experience and product capabilities.
- **Diagrams:** User-facing flows, feature components, integration points.
- **Callouts:** Focus on "How this affects the user" and "What this enables."

### New Engineers (onboarding)

- **Vocabulary:** Can use technical terms but define less common ones.
- **Detail level:** More depth — include directory structure details, framework choices, key patterns.
- **Diagrams:** Architecture and data flow with more nodes. Include entry points.
- **Callouts:** Focus on "Where to look" and "What to know before contributing."

---

## Section Templates by Mode

### IDEA Mode Sections

Generate sections based on patterns detected in the input text. Each section follows this template:

```html
<details>
  <summary>{{SECTION_TITLE}}</summary>
  <div class="section-content">
    <p>{{PLAIN_LANGUAGE_EXPLANATION}}</p>
    <pre class="mermaid">{{MERMAID_DIAGRAM}}</pre>
    <p class="diagram-caption">{{DIAGRAM_CAPTION}}</p>
    <div class="callout">
      <strong>Why this matters:</strong> {{RELEVANCE_TO_AUDIENCE}}
    </div>
  </div>
</details>
```

### REPO Mode Sections (single repo)

Generate these sections in order:

1. **What This Project Does** — no diagram. 2-3 plain-language sentences distilled from README.
2. **How It's Built** — `flowchart` architecture diagram. Explain components and their roles.
3. **Project Structure** — `mindmap` diagram. Annotate each directory with what it contains.
4. **What It Depends On** — dependency table (use `.dep-table` class). Group by category.
5. **How Components Connect** — `flowchart` data/control flow. Only if repo has 3+ distinct components.
6. **Key Takeaways** — bulleted list, no diagram. 3-5 most important things.

### Multi-Repo Sections

**Unified layout (related repos):**

1. Overview (combined)
2. System Architecture — cross-repo `flowchart` showing all repos and their relationships
3. Per-repo deep dive (collapsible, using REPO mode sections)
4. How These Projects Connect — cross-reference diagram and explanation
5. Shared Dependencies — what they have in common
6. Key Takeaways

**Separate layout (unrelated repos):**

1. Overview (comparison summary)
2. Per-repo collapsible section (full REPO mode sections for each)
3. Key Takeaways (per repo)

### MIXED Mode Sections

1. Overview (weaving concept + repos)
2. Concept sections (from IDEA mode analysis)
3. Per-repo sections (from REPO mode analysis)
4. How It All Fits Together — synthesis diagram + explanation
5. Key Takeaways

---

## Dependency Manifest Detection

When scanning a repo, check for these files to determine the ecosystem and parse dependencies:

| Ecosystem    | Manifest Files                                              | Read These                                      |
| ------------ | ----------------------------------------------------------- | ----------------------------------------------- |
| Node/JS/TS   | `package.json`                                              | `dependencies`, `devDependencies`, `workspaces` |
| Python       | `pyproject.toml`, `requirements.txt`, `setup.py`, `Pipfile` | project dependencies, dev extras                |
| Go           | `go.mod`                                                    | `require` block                                 |
| Rust         | `Cargo.toml`                                                | `[dependencies]`, `[dev-dependencies]`          |
| Java/Kotlin  | `pom.xml`, `build.gradle`, `build.gradle.kts`               | dependency declarations                         |
| .NET/C#      | `*.csproj`, `*.sln`                                         | `PackageReference` elements                     |
| Dart/Flutter | `pubspec.yaml`                                              | `dependencies`, `dev_dependencies`              |
| Ruby         | `Gemfile`                                                   | `gem` declarations                              |

**Do not read lock files** (`package-lock.json`, `go.sum`, `yarn.lock`, etc.) — they are too large and redundant for dependency analysis.

---

## Large Repo Detection

| Signal                 | Threshold                                                                            | Action                           |
| ---------------------- | ------------------------------------------------------------------------------------ | -------------------------------- |
| Top-level entries      | > 80                                                                                 | Ask user for focus areas         |
| Monorepo markers found | `packages/`, `apps/`, `services/`, `go.work`, `pnpm-workspace.yaml` with > 8 entries | Ask which packages to analyze    |
| Multiple ecosystems    | > 3 different manifest types                                                         | Ask for primary language/service |

Monorepo markers: `packages/`, `apps/`, `services/`, `modules/`, `libs/`, `pnpm-workspace.yaml`, `lerna.json`, root `package.json` with `"workspaces"`, `go.work`.

---

## File Delivery

1. Generate filename: `tpm-visualize-{YYYY-MM-DD-HHmmss}.html`
2. Write complete HTML to `/tmp/{filename}`
3. Copy this skill's `references/vendor/mermaid/` directory to `/tmp/vendor/mermaid/` so `./vendor/mermaid/mermaid.min.js` resolves from the HTML file
4. Execute: `open /tmp/{filename}` on macOS, `xdg-open` on Linux, or `start` on Windows. If the command fails or the platform is unknown, skip and proceed to step 5.
5. Report to user: `"Visualization written to: /tmp/{filename}"` — if auto-open succeeded, add `"— opened in browser"`

---

## Common Failure Modes

| Failure mode                        | Signs                                                                          | Corrective action                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Jargon leaks into explanations**  | Non-technical readers encounter undefined terms                                | Audit every section; add missing terms to glossary or replace with plain language                                                          |
| **Mermaid syntax error**            | Error box renders in browser instead of diagram                                | Check for: unquoted special characters, missing direction declaration (`flowchart TB`), colons in node IDs, parentheses in unquoted labels |
| **Page is too long**                | Endless scrolling, sections have 5+ paragraphs                                 | Shorten to 2-3 paragraphs max per section; push detail into nested collapsible subsections                                                 |
| **Diagram is a blob**               | 20+ nodes with no grouping                                                     | Use subgraphs; limit top-level nodes to 5-8; move detail to collapsible subsections                                                        |
| **README copy-paste**               | "What This Project Does" is the raw README                                     | Distill to 2-3 plain-language sentences; strip setup instructions, badges, contribution guides                                             |
| **Large repo overwhelms context**   | Skill scans thousands of files                                                 | Detect large repos via top-level entry count; ask user for focus areas before deep scan                                                    |
| **Cross-repo relationships missed** | Multi-repo view shows isolated repos that actually share deps                  | Compare dependency manifests; check for cross-repo imports in manifest files                                                               |
| **Audience level ignored**          | Executive page has implementation details                                      | Re-read audience parameter before generating each section; apply audience adaptation rules above                                           |
| **Vendor bundle missing**           | Diagrams don't render; console shows 404 for `./vendor/mermaid/mermaid.min.js` | Copy `references/vendor/mermaid/` from this skill into the same directory as the generated HTML before opening                             |
| **Browser auto-open fails**         | `open` command not found or silent failure on Linux/Windows                    | Use `xdg-open` on Linux, `start` on Windows; if platform is unknown or command fails, skip and report the file path only                   |
