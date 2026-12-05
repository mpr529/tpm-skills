# Cross-Pillar Themes, Dependencies & Open Threads (as of Nov 23, 2026)

Use this to answer "what's connected to what," "what should I raise with Julie/Deepak," and "what's still open." Each line cites the pillar file(s) or meeting(s) to read for detail.

## 1. Agent Studio / Intelligent Builder GA (target: announce at **Fuse ~Feb 15**)

- Owner: A&A (Deepak, Rob Carroll, Ian Craddock). Needs P0 capabilities from other pillars: doc create/edit (R&P — WARP, Joel; "World Trade Center building"), spreadsheets for agents at runtime, presentations (no agentic capability yet), tasking & processes (low effort).
- Runtime: LlamaIndex → LangGraph deep agents, Agent Studio mid-Jan; InfoSec standard path (no internet for agents, no script code-gen-to-prod). RED-9011.
- Cohort held at 25 free EAP; goal 3–5 customers live w/ 3–5 agents. Templates 3 → 17. North star: 50% IB EAP customers willing to pay by Dec 31.
- MCP: 5 returning orgs vs 12 goal by 12/31 (cap 11 without more sign-ups).
- Open: R&P trade-off conversation (Tuesday after Nov 19); GRC not on agent service (Drew write-up); AI-managed scripts write path (InfoSec threat model).
- See: meetings/2026_11_11_ai_automation.md, 2026_11_19_ai_automation.md, pillars/ai_automation.md, pillars/reports_productivity.md

## 2. Unstructured data → Fact Repo (the structural fix behind many problems)

- FR tie-outs (failing UMUX-Lite; "we have it on our website"), roll-forward (non-tagged data), Sustainability SMF setup (~40% of SR implementation), CRR facts, FSO — all bottleneck on unstructured spreadsheet/document data.
- Deepak: two paths — push AI on unstructured data AND model SEC reporting in Fact Repo (solves tagging, tie-out, roll-forward). Decision: do both concurrently.
- Jams: Dec 3 Fact Repo / roll-forward (FR + DF + Projects — "it's all the same roll forward"); Dec 8–10 tie-out MVP; early-Dec sustainability data journey workshop.
- DF needs fast data journey mapping ("weeks, not months") and UX staffing (Jeremy Murray, UXR) — Julie wants pillar-mapped staffing, not moving designers.
- See: meetings/2026-11-03 & 11-20 FR, 2026-11-12 DF, 2026-11-23 SM; pillars/data_foundation.md

## 3. Bank of America (top account, ~$5M ARR) — Do-Not-Use status

- Two reasons: **IP restrictions** (delivered Sep–Oct by Frameworks/Nick vdM; waiting on BoA 3rd-party cyber assessment) and **accessibility** (473 issues; Sust + Processes ≈ 50%; one-shot line-by-line retest; March renewal).
- Deepak/Chase: build one holistic plan of all BoA commitments across pillars — "murky." Lynn combined BoA calls; Behdad monthly escalation.
- By Nov 17: "BofA might not be a renewal risk any longer," but DOJ Title II (Apr 2027) and EAA (in force) still drive a11y. Q1 external retest → refreshed, solution-scoped ACRs (~$100–200K; Matt Pruett sponsor).
- See: meetings/2026_11_10_reports_productivity.md, 2026_11_11_frameworks.md; pillars/reports_productivity.md, frameworks.md

## 4. EMEA / Integrated Reporting / implementation speed

- EMEA SR down 25% YoY; DACH the only growth; corporate win rate 6.7%; Lucanet integrated FR+SR; competitors quote 3–4 wk implementations vs 8–12 wk (FR) / 3–4 mo (SR).
- Workshop: no standalone "better together" value; pain = cost/time/implementation. Strongest WTP: regulatory/obligation tracking (2027). Agentic importer for prior-year reports (R&P onboarding) is the lever — Drew assessing extension without derailing.
- Unresolved: integrated-reporting SKU at flat revenue (pushback); SR packaging split (data collection vs reporting).
- Current Carbon now winning in Europe (ADM, PwC Norway). Deepak sequence: Carbon S1/2/3 → Unified Sustainability → Integrated Reporting.
- See: meetings/2026-11-04 & 11-23 SM; pillars/sustainability.md

## 5. Pricing & packaging of new things (repeated blocker)

- Data products (Comments, Activity log) — GA undated; Chase: bundle in Advanced, pull out later; Deepak: different cost models, "data and AI story." Owner: pricing committee → ELT (Deepak, Sherry); Julian architects.
- Large Knowledge Bases — no GA until pricing. Consumption pricing stalled (thin Q4 metering baseline). HYOK RBC — free in EAP, charge at renewal. Integrated reporting SKU. Lynn connecting product ↔ P&P.
- See: DF Nov 12, A&A Nov 11, FW Nov 11, SM Nov 23

## 6. AI metering, telemetry & "real" adoption

- Metering dashboard v1 (33 features, nearly no usage); requirements still being locked; Deepak/Chase want it **live** by YE, not a plan. Snowflake = system of record; Amplitude front-end; LiteLLM gateway metering from Dec.
- Adoption dashboards count "looky-loos" — instrumentation framework (chat/canvas/flow, drop-off). Deepak: keep the OKR metric simple (agentic runs per login).
- Weekly Monday EAP report (Rob + Olivia/CPX).
- See: P&T Ops Nov 20, A&A Nov 11 & 19

## 7. Security / compliance gates (InfoSec appears everywhere)

- FedRAMP VDR (Dec 7; Right Scale vendor trouble; CAP if missed; grace to Mar 7), FedRAMP NTC-0014 Dec 7, Mythos (board request; ~750 repos; pair scanning with Software Factory remediation), RED-9011 deep agents, AI-written scripts threat model, scripting service gaps, GRCOPS-4979 (cleared), EU AI Act Art. 50 (Dec 2), ISO 42001 prep, Capital One least-privilege (done), CrowdStrike entitlements.
- See: PlatOps Nov 5, A&A, P&T Ops

## 8. Bets → home-team handoff & capacity

- FR: bet teams built for Amplify stage, then "dumped" (Agentic 8-K, Roll-Forward; July copy prototype thrown away). Drew: define bets around C0/EAP/GA; Ashley: resourced home team before starting. Bet process revamp (Charles + Shankar).
- Capacity: Standard Capacity Tool (419 eng, ~4,500 wks Q1, >25% KTLO); 30-day allocation bars in decks; Chase pushes standardized capacity view across pillars and EM buy-in.
- Resource asks open: FR Sr Eng + Sr Staff+ (roll-forward), 4 SWE Q1 (performance reporting); Sust 4 ring-fenced Scope 3 engineers (approved, contractor backfill); DF UXR + Jeremy Murray.

## 9. Brand refresh / UniFi V2 / TypeScript

- Converge brand with agentic-first apps (Agent Studio first logo; agentic MER prototype; Growth Workiva Regulatory); don't retrofit legacy; ELT preview of top 3 concepts; shell inclusion decided by Julie M + Deepak after mocks. Shell GA January; split-view deprecation decision Dec 15. R&P asked "timing expectations on brand updates?" TS migration GA end of 2027 (at risk); accessibility depends on modernization.

## 10. Governance & operating-model gaps leadership keeps poking

- North star metrics "not documented in Jira" for R&P, DF, Frameworks L1s; PlatOps ideating a controls-maturity metric.
- PMs not yet trusting the new operating model (back channels); 11 IC PMs not on AI PDLC (Deepak: find the real reason); customer contractual commitments catalog (Product Council used to own; <15 historically — Chase).
- Lynn: "if you're generating this deck out of Jira, should we be putting everything in Jira?" → yes.
