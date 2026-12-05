# P&T Operations Pillar

**Pillar leads:** Lynn Nagel (Product), Tim Rash (Engineering), Thian-Peng Ter (Engineering), Julie Mathers (UX), Mike Robbins (PMO/TPM). Also heavily involved: Levi Nichols (product lead, AI PDLC/Builder OS), Jenny Gibbs (Hosted MCPs, Marketplace, Cursor Cloud Agents), Rick Maples (PMO Ops; built the Pillar Reviews Drive structure), Kevin Machos, Laura Ward.

## Review: Nov 20, 2026 — "P&T Operations Pillar Review"

Sources: live deck https://docs.google.com/presentation/d/1X5gyWc9PFGg6CFSQczwbHjyjcP-iEE--_v2FBjki7B8 (last edited Mike Robbins); PDF exports "P&T Operations Pillar Review Pre-Read for November 20 2026.pdf" (Chase Klassen, Nov 20 04:27) and "P&T Operations Pillar Review November 20 2026.pdf" (Mike Robbins, final). Format: **initiative-by-initiative** (Vision → North Stars → status table → deep dives), NOT the standard Milestones/Key Topics/Actions template. Comment thread: Lynn wants roadmaps for each initiative "given this is our only forum for visibility"; Mike tested one-slide-per-L2 vs rows, keeping detail in appendix. Lynn: "If you are generating this deck out of Jira, should we be putting everything in Jira?" → Mike: yes, clean up Jira and sync.

### TPMO-1430 AI PDLC — ON TRACK

Vision: embed AI across product dev lifecycle (discovery, design, dev, enablement) for P&T, PMM, CPX, Sales. North stars: **100% of PMs using the tool by 12/31/2026**; 100% UX designers/researchers/content by 6/30/2027; support all enablement artifacts for PMM, CPX, Sales by 6/30/2027. Leads: Product Lynn Nagel, Eng Tim Rash, UX Julie Mathers, TPM Mike Robbins.

- Move users to Builder OS — in progress — everyone in Product on Builder OS by 1/15/2027 (ETA 12/31/2026 in Jira).
- Hosted MCPs (TPMO-997, owner Jenny Gibbs) — first servers GA 9/28 (Jira, Confluence, Datadog, Datadog Gov); per-user auth live Jira & Confluence; **GRCOPS-4979 approved (security ticket that was the blocker) → green**. Group 2 (Splunk, Unify) from wk of Nov 16. Risks: Datadog Gov has no OAuth; commercial OAuth in preview. Blockers: GitHub MCP RED-9013, GRCOPS-5481.
- Plug-ins (AI & MCP) Marketplace (TPMO-1001) — internal GA 10/07; post-MVP continues; slower adds while lead eng on Software Factory bet.
- Usage: total projects 13 → 33 → 153 (+120); unique users 12 → 26 → 69 (+43) (7/1, 8/27, 11/18).
- **IC PM adoption: 71% (27 of 38) as of Nov 17; CPO goal 100% by 12/31.** Flattened — no new adopters in 2 weeks. WAU 20 (wk Nov 9, record) vs prior 4-wk avg 16.3. **Ask: targeted nudges to remaining 11 IC PMs and their managers.** Growth (Agustin Mestre's group) 63% (5 of 8), onboarded Nov 5.
  - By manager: Deepak direct 6/8 (not yet: Aaron Robles, Jackie Chen); Jindrich Liska 7/8 (Hamzah Teladia); Pete Marzullo 6/8 (Alessio Ancis — engaged, Corrie Wagner); Joel Barbour 5/6 (Behdad Shayegan); Allison Ritscher 3/4 (Jake Jackson); **Mike Salem 0/3** (Dave Eickelberg, Ruby Blau, Stephen Whinston); Jasmine Zhuang 0/1 (Andrew Schilling).
  - Open question (Levi): push remaining 11 in current tool or wait for Builder OS?
- Hosted MCP usage: **369 people since Oct 27**; busiest day Tue Nov 17 (179 people, 18 new). 7 servers; Jira leads (202 people); GitHub 4 → 14; Confluence 110 → 51. Calls +44% (17.3K → 24.8K, wk Nov 2 → Nov 9). Source: Amplitude Hosted MCPs dashboard.
- **Builder OS ("the BOSs")** — "operating system for how Workiva builds products"; hosted home for triad to plan/build/share/launch with AI + shared context; one foundation for identity, context, data. Users: PM/UX/ENG (primary), TPM (Jira stays SoT), Leadership (informed at stage gates), GTM, AI Enablement Team (owns platform). Enabler, not standalone KB/prototyping tool/doc platform. Qualities: easier login (no GitHub creds/MCP setup), in-app chat, Google/Jira/Confluence integration. "Ask the portfolio a question" concept.
  - Roadmap: **Jan 15** move AI PDLC 1.0 users to BOS; **Jan 31** v2 skills + templates, stage gate checklist + Slack updates, stage gate artifacts (quality skills), all active projects in BOS; **Mar 31** history & audit trail, in-app chat + hosted MCPs, permissions/roles, AI Governance V1; **Jun 30** UXR/UXC/UXD improvements, prototyping app, enablement skills v2 + launch skills v1.
  - TPMO-1723 in-app chat w/ hosted MCPs — not started; architecture undecided.

### TPMO-1431 AI SDLC: Eng Enablement & Efficiency — ON TRACK

Vision: AI-native tooling, agentic workflows, shared standards & guardrails for every eng team; "the multiplier that turns strategy into shipped value." North stars (by 12/31/2027, read together): **PR volume +50%; PR cycle time −20%; all-in PR cost −≥20% (AI spend + engineer time); hold change failure rate & escaped defects constant.** Leads: Eng Tim Rash, TPM Mike Robbins (no Product/UX).

- Cursor Cloud Agents (TPMO-1000) — Done, GA Sep 8.
- Cycle Metrics / Single Pane of Glass (TPMO-285, Rick Maples) — Done (MVP 10/13); L1/L2 logic revisions open.
- AI SDLC Capabilities / **Software Factory Bet** (TPMO-1214) — in progress, midway; SFBET-1 Factory Platform (Temporal), SFBET-2 Agent Readiness, SFBET-22 Portable Agents, SFBET-35 Factory Hardening all open. Eng lead Dustin Pauze, Tim Rash.
- Software Factory does: (1) steady pipeline of KTLO work (Cursor Cloud Agents + Temporal); (2) well-defined new product work w/ human review; (3) agents replicate/augment roles (QA, security, requirements, architecture, orchestration).
- Cloud agents enable: general-purpose async coding agents; Cursor Projects; review agents (compliance, Splunk logging, security; approval agents POC); automations — **Nightwatch** (flaky test remediation, new error remediation), support bots.
- TPMO-1865 Agents as code — not started (PTAI-722, PTAI-806; secrets allowlisted).
- TPMO-281 OMG Operational Work Stream (Operating Model Working Group) — done/closing. TPMO-290 Eng Ops tooling/agents (Jeff Rudnick) — done.

### TPMO-1512 Product Success — ON TRACK

Vision: make adoption as intentional as innovation; adoption framework + dashboards. North stars: 100% priority products w/ standard instrumentation, adoption dashboards, baselines by 6/30/2027; measurable QoQ usage improvement for priority capabilities by 12/31/2027 (Kevin Machos suggests dropping "QoQ"); internal enablement NPS 50+ (PMM, Sales, CPX) by 12/31/2027. Leads: Product Lynn Nagel, Eng D&A.

- Outbound PM: Intelligent Builder EAP > LA > GA (objective: material feedback from 6 of 25 customers); AI Adoption Framework (Q1; OPM–CPX–SC trial); Commercialization/Launch/Enablement Playbook (Q1; SM & FR sessions Dec/Jan incl. commercial roadmap); Partner Enablement Strategy (1/15/2027); From the Field feedback (ongoing; VoC fast track for AI).
- Product data analytics: AI Feature Instrumentation Standardization (chat vs canvas vs flow; Q1; ask: product leaders support PMs updating); AI Adoption Dashboard v2 (Q1); **AI Metering Dashboard v1 — Done; decision: OK to release?** (token costs by feature/customer); Solutions Dashboard v2 (feedback from Pete, Hillary, Annalee).
  - AI Feature Instrumentation Framework: journeys = Agentic only / Manual only / Hybrid 1 (agentic → Partial Value 1 then manual) / Hybrid 2 (→ Partial Value 2); stages Start → Setup → PV1 → PV2 → Full Value.
- Product ops: C0/EAP > Launch status reports; EAP program standardization (Q1); **New Commercial Roadmap Program (2/1/2027) — evolution from roadmap selling to "C0 confidence = commercialization"**; VoC CPX Product Hit List; continuous roadmap planning.
- Strategy/training: AI metering requirements; required AI training for PM & UX 1&2 (ask: leaders preserve PM time to learn); AI governance training; UX training for all Product; AI UX standards (when chat vs canvas vs flow).

### Additional P&T Ops projects

Done: Initiative Dashboard Jira L1/L2 template rollout (PMO Ops); TPM → EM changeover update dashboard. In progress: UX Optimization effort (UX Ops; cross-functional team, plan Dec 3 — problem: UX items cut to hit ship dates never return); Standard Capacity Tool (Eng Ops, Q4; Thian-Peng demo); Technology Modernization Compliance Tracker (Eng Ops, Q4); Bets Process Updates (Sankar Narayanan); **Heads Up risk tracking tool (PMO Ops, Q1 '27)**; LINK '27 planning. Future: PMO Ops tools into BOS; alerting/change log; Capability ticket type / Jira Plans (on hold). Ops roadmap Now (Q4): Jira L1/L2 template updates, TS migration of PMO tools, AI audit access skill, Heads Up, capacity tool reqs, UX ticket process, etc. Next (Q1 2027): 14 items incl. cross-pillar retros, cone of probability, kanban velocity, TPM personal assistant framework, training videos/office hours. Backlog intake: agent adds row to Backlog tab; priority = row position.

### VoC customer reactions (Nov 18)

Appreciative replies (Swiss RE, KPERS, EDEKA) to Speaker Notes etc.; follow-ups: hide speaker notes by default; PDF export incl. speaker notes.
