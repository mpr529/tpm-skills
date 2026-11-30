# Data Foundation Pillar

**Pillar leads:** Allison Ritscher (PM), Patrick Campagnano (Eng), Daniel Sunden (UX), Matt Keefer (TPM) **Senior P&T leadership:** Deepak, Clay, Drew, Chase, Lynn, Julie

## Review: Nov 12, 2026 — "Data Foundation Pillar Review 11-12-26"

Source: https://docs.google.com/presentation/d/1C4UyzgKtNb6erQ3QrfLGUVhDF1c_YqSdqg0xKrhS8Lw (last edited Matthew Keefer). Previous review Oct 23. Standard template incl. **Board Roadmap Check** (Oct BoD update) and Key Efforts the BoD update doesn't show.

### Shipped since Oct 23

Entity 360 GA Oct 23 (all prod); Reporting Obligations GA Oct 23 (API release Nov 16); Financial Statement Orchestration EAP Oct 23 (with MER Advanced launch); Fact Data Model EAP Oct 23 (every Fact Repo number stored w/ units); BI Analytics Hub + Drill-to-Detail GA Nov 9 (Carbon customers only); Self-Service Comment Insights C0 Nov 9 (Limited EAP before EOY: **Barclays & Amazon**).

### Board roadmap check (pillar work on Oct BoD update)

- Entity 360 + Reporting Obligations — GA Oct 23 → add as Nov shipped
- BI Visualization Templates — EAP Nov, on track → hold Nov
- Workiva BI Dashboards & Templates — EAP Jan, AT RISK (not started; waits on estimates) → keep Jan, at risk
- Builder Data Hub Customer-Defined Data Models — EAP later Q1, on track (measures/SST near done; IAM at risk)
- Self-Service Comment Insights — EAP later Q1 → **move up EAP to Dec** (GA waits on pricing)
- Activity Data Product for Audit Logs — EAP Dec, on track (Splunk C0 on; Cube view in dev) → rollout Dec 15
- Agentic CRR (Growth) — GA later Q1, on track → hold late Q1

### Key efforts not on BoD update

PCAF data product (AT RISK; needs licensed data from SUS; GA Q1); CRR on Fact Repo (AT RISK; dev jam; plan Nov 20); Fact Data Model (support ETB EAP feedback); FSO (features end Q4/early Q1); BYOK spike + Wdata multi-key (customer commitment Dec 15 for multi-key); Carbon data into Fact Repo (NOT STARTED; unblocks NextGen Carbon EAP + SIP EAP; carbon facts Dec 11).

### Key topics

1. **Design & research staffing** (owner Daniel Sunden) — needs UXR for cross-workspace incl. data ingestion; UXD for core persona data journey & multi-solution vision. Risk: disjointed designs; Projects data story lacks owner. Proposal: 1 UXR consult Dec, resourced Jan; shift **Jeremy Murray** to Data Foundation in Dec; multi-solution vision TBD. **Ask: Julie M support moving Jeremy + identify UXR consultant.**
2. **CRR adoption of Fact Repo** (owner Patrick C.) — AT RISK for EOY; critical path = data migration; **aligned execution plan needed by 11/20 for Julie I.** Spreadsheet data → Fact Repo bet moved to Q1 (TPMO-1676). Plan: 5-week bet, 3 Fact Repo + DMX engineers (Eric J., Jacob S., +1 DMX TBD); Joel M. (CRR migration); Max P. (rich text facts); Kyle M. (architecture). Scope: CRR fact model, custom metrics, rich text facts, location data object, reporting obligations at solution level, business data CRUD, Fact Repo perf. BYOK follows Q1. No ask.
3. **Pricing & packaging blocks Data Products GA** (owner Brian Meyers) — cleared product review Nov 9; EAP unblocked (gating + legal language); GA undated until pricing. Open: level to monetize (Carbon, GRC table stakes; FR may pay). Options: platform data products offer / generic analytics add-on / price each data product. **Ask: land monetization decision by EOY.** Owners: Brian Meyers (product), Julian (P&P), Bon (PMM).

### Product reviews (since Oct 23)

FSO EAP (Siju Varghese) — hold on Beta/LA, refine exit criteria, Nov 5; Fact Data Model EAP (Jake Jackson) — hold, Nov 5 → proceed to Beta/LA Nov 12; Self-Service Comment Insights Dev (Brian Meyers) — conditionally approved for C0, P&P to set monetization, Nov 9; Builder Data Hub Dev (Meg Louw) — proceed to C0, Nov 12.

### Demo candidates

Self-Service Comment Insights (Brian Meyers); BDH prototype (Meg Louw; expanded measures, Snowflake as source).

### L1s (Jira Nov 10)

- **Analytics Repositories** — UXD Yun Suk Choi, TPM Anita Miller. One governed catalog for ERPs, Snowflake, Workiva data; **replaces Wdata**. L2s: Data Product for PCAF (GA Dec 15), Entity Data Product (done), Activity Data Product (EAP Dec 15), BI Analytics for Carbon (GA Mar 31), Builder Data Hub, Self-Service Comment Insights (EAP Dec 31).
- **Fact Repository** — UXD Gabi Georgieva, TPM Breanna Whipple. Define data once (GRC, SUS, FR), reuse with lineage (Evergreen platform). L2s: CRR Adoption of Fact Repo, BET Spreadsheet data into Fact Repo, Reporting Obligations (API 11-16), Fact Data Model (GA Mar 31), Entity 360, FSO.
- North star metrics not documented in Jira.
