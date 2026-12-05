# Reports & Productivity (R&P / RP) Pillar

**Pillar leads:** Joel Barbour (PM), Bryon Marks (Eng), Chih Hsiao (UX), Ryan King (TPM). Accessibility lead: Behdad Shayegan. **Senior P&T leadership:** Deepak Bharadwaj, Chase Klassen, Julie Mathers, Drew Morrell

## Review: Nov 10, 2026 — "RP Pillar Review November 10" (Session ID RP 2026-11-09)

Source: https://docs.google.com/presentation/d/1-8o8IKnY4ULSicbi7J0wSPKvHkqm4Yaxb8QmaWugG3k (last edited Ryan King). Custom format (not the standard template): Initiative Health → Accessibility → Actions. Agenda note: "Do we have anything for P&T Reveals?"

### R&P at a glance (taglines)

Agentic Doc Creation & Editing — "home for humans and agents working together"; AI/Agentic Onboarding — "shrink human effort to get documents into Workiva"; BYOF — "from 2–3 months to 2–3 minutes"; VoC — "delivering what customers long asked for". Also delivers under: Agentic Group Reporting (Internal Tie-Out Agent), Optimize & Elevate UX (TS migration, Agent Calc, toolbar & panel), AI Trust (EU AI Act Art. 50, Agent Studio Linking, citations), Reliability & Performance (DocPlat <6s), Agentic Reg Compliance (Automated Tables SOI).

### Initiative health

- **TPMO-47 BYOF** (Michael Liss) GREEN — post-GA 11/4: 1,956 font files added (US 664, EU 1,124, APAC 152, CA 16); 118 customers contacted, 36 compliant; **$21,920 realized, $130K mitigated**. Waves 3 (580), 4 (437), 5 (434) by end Nov. Road to BAU (TPMO-1427): editing tools/blackline/Amplitude end Nov; wFont removal Dec 31; full BAU end Jan 2027. Font spend projected $2.8M in 2026.
- **TPMO-1333 Agentic Doc Creation & Editing** (Ryan King) GREEN — TPMO-564 Managed Links partner-only EAP live 11/3 (spikes to unblock Q1 Sust EAP); TPMO-952 AI Grammar Check sandbox end Nov, GA YE; TPMO-1211 Comments AI prod AI-read kicked off 11/3, Beta/C0 12/31; TPMO-958 Content Suggestions UX handoff wk of 11/16.
- **TPMO-1338 AI/Agentic Onboarding** (Jenna Smith) GREEN — TPMO-1245 CPX Onboarding: CPX testing early Q1 2027, M1–M2 by end Q1. MVP = one generic DOCX exhibit importer. Leadership asked to share demo with CPX sooner.
- **TPMO-459 VoC** (Ryan King) GREEN — shipped Comments Dashboard (TPMO-357) 11/2; Speaker Notes (TPMO-699) all prod 11/3 (AI Speaker Notes sandbox, GA 11/30); Filtered Comments PDF (TPMO-708) GA 11/17. Next: Charts Pattern Fill (701) end Nov; Cell Padding (694) 11/30.
- RP capabilities in other initiatives: TPMO-925 Tie-Out Agent (AT RISK; EAP 12/31, no GA in Q4; grouping-error testing catches ~2/3 injected errors vs ~20% prod; PSM review of filings); TPMO-846 TS Migration Products Tier (AT RISK; format-painter exposed illogical module deps → switching to decoupling-style migration; GA 12/31/2027); TPMO-88 Automated Tables SOI (green; webinar Nov 19); TPMO-805 EU AI Act Art. 50 (green; legal date Dec 2; AI-assisted metadata live for PDF/DOCX/XLSX/XHTML); TPMO-1446 Panel Modernization (GA 12/31); TPMO-1445 Toolbar Modernization (EAP 12/31; open: coexistence with legacy GRC ribbon); TPMO-1413 Agent Studio Linking (C0 12/31, unblocks Global Companion); TPMO-471 DocPlat <6s (GA 12/31; last ~6.4s 10/29; Oct 15 prod rollback); TPMO-951 Agent Calc (GA end Jan 2027, pulled in from 2/15); TPMO-1571 Sustainability accessibility paydown (discovery).

### Key topic — Accessibility

- **Bank of America DNU (Do Not Use)** — can't grow account until removed. BoA escalated **473 issues**; need majority fixed. **March renewal**; retest ASAP (they test prod only). Files, Home, Shell, Create Menu refactored in 2026. **Sustainability + Processes = 234 of 473** unremediated.
- Market risk: **US Pub Sec DOJ Title II (April 2027**, already delayed once; risk on govt agency → litigation/fines); **EMEA EAA (June 2025**, risk on vendors → fines, market withdrawal).
- Tried: 6-week tiger team fixed only 60 issues; AI couldn't overcome lack of domain expertise/integration testing. Lesson: teams must own their accessibility issues; leadership must drive focus. Unify + TypeScript is the structural answer.
- Ask: Processes & Sustainability prioritize Q4 fixes (L2s cut); BoA retest by YE. After: Q1 budget for new accessibility audit (VP Pub Sec Sales Matt Pruett sponsor); ACR changes — comparative analysis, honest full-platform, multiple solution-scoped ACRs, yearly.

### Actions (RP 2026-11-09)

Capture capacity across L1s for next review (Ryan King, 11/23); follow up w/ Sus & Processes on LOE (Behdad, 11/23); provide list of customers dissatisfied with accessibility to Chase Klassen (Behdad, 11/23).

## Review: Nov 17, 2026 — "Reports and Productivity Pillar Review 11-17-26" (Session ID R&P 2026-11-17; title slide says Tue Nov 24)

Source: https://docs.google.com/presentation/d/1t4JcIWHUcRLjxv2yNbAxadx08IqzEsOTfWme3Cji07w (last edited Ryan King). Standard template, 60 min of key topics.

### Key topics

1. **Agentic Editing Strategy** (~30m) — alignment with Agent Studio; definition of the strategy. (Context: A&A pillar asked R&P to consider capacity for P0 Agent Studio doc create/edit capabilities.)
2. **Unify & Shell rough strategy** (~15m) — ask: timing expectations on brand updates?
3. **Accessibility** (~15m) — BoA may no longer be a renewal risk, but DOJ Title II and EAA deadlines unchanged. Current plan: 1 resource each from **Processes, Tasking, Sustainability** on Behdad's prioritized low-hanging-fruit list through YE; plus TS landing page + new DocPlat toolbar → significant drop in issues. **Early 2027: pay external provider for new testing → refreshed ACRs for GTM** (why Q1, smaller-scoped ACRs). Working on org-wide accessibility identity statement.

### Shipped since Nov 10

AI Speaker Notes (VoC) — C0 Nov 10 (native per-slide speaker notes in Presentations incl. Presenter Mode).

### Last actions

Capacity across L1s — Ryan King — Done; Sus & Processes LOE — Behdad — In progress; dissatisfied-customer list to Chase — Behdad — Done.

### L1s & allocation (30d)

- Agentic Document Creation & Editing — PM Joel Barbour, ENG Taylor Anderson, UXD Jeff Farber, TPM Ryan King — 6%. L2s: Multi-Doc & Linking (GA Jan 31 2027), Comments AI Read (C0 Dec 31), Content Suggestions Persistence, AI Grammar Check (GA Dec 31), Managed Links Sust & ETB, Doc Editing Renderer (GA Jan 31), Doc Editing Writes (Opportunity), Content Suggestions First Use (Scoping), Managed Links Auto Tables (not started), Agentic Drafting (Opportunity).
- AI/Agentic Onboarding — PM Holly Rutter, ENG Ross Sickora (EM)/Addison Benzshawel (TL), UXD Jeff Farber, TPM Jenna Smith — 4%. CPX Onboarding MVP M1–M2 (in progress), M3–M5 scoping/opportunity.
- BYOF / Font Management — PM Sonya Strage, ENG Andrew Quizi, UXD Michael S Davis, TPM Michael Liss — 4%. Road to BAU GA Jan 31 2027; GA done.
- Voice of Customer — PM Lynn Nagel, ENG Bryon Marks, TPM Ryan King — **19%**. 38 L2s incl. AI Speaker Notes (GA Nov 30), Comment UI for Density, Calc Optimizations, Documents Accessibility Q4 (EAP Dec 31), Importing Editable Charts (GA Jan 31), Charts Pattern Fill (GA Nov 30).
- Contributes to other pillars' L1s: Agentic MER 1.5%, Fact Repository 1.5% (PM Allison Ritscher, TPM Breanna Whipple), Reliability & Performance (PM Mike Salem, ENG Brady Becker, TPM Briana Buendia; DocPlat <6s GA Dec 31), Agentic Reg Compliance 9.5% (Auto Tables SOI), AI Trust 0.5%, Agentic Group Reporting 2.3% (Tie-Out Q4 EAP Dec 31), Optimize & Elevate UX 5.8% (PM Joel Barbour, ENG Trent Grover, UXD Brad Neal, TPM Briana Buendia; TS Migration Reports GA Dec 31 2027).
- Note: North star metrics "not documented in Jira" for every R&P L1 — a gap.
