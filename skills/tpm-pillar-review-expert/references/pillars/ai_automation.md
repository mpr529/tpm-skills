# AI & Automation Pillar

**Pillar leads:** Deepak Bharadwaj (PM), Amit Sethi (Eng), Daniel Sunden (UX), Rob Carroll (TPM) **Senior P&T leadership:** Deepak, Clay, Drew, Chase, Lynn, Julie

## Review: Nov 19, 2026 — "AI & Automation Pillar Review 11-19-26"

Source: https://docs.google.com/presentation/d/1ixfKX6DKWjNcAjlnA39KW8u8qkl5vJT0YtUYqZ3HOBM (last edited Deepak Bharadwaj) Agenda: Key efforts by solution · Last review's actions · Key topics · Product reviews · Demo candidates · Today's actions · Appendix L1/L2.

### Key efforts by solution (status / now / next)

- Agent Studio — Long-running tasks & templates: AT RISK; skill-file templates wait on runtime security review; GA Dec 31 at risk.
- Agent Studio — AI-managed scripts: AT RISK; read-only tools in build, writes wait on InfoSec; InfoSec threat model Nov 20.
- Knowledge & MCP — Knowledge at scale: AT RISK; large KBs in EAP, no GA date until pricing set; Spreadsheets EAP Dec 31.
- Knowledge & MCP — Workiva MCP & AI assistants: ON TRACK; ChatGPT plugin live Nov 10; MER tools EAP by Dec 31; MCP GA Mar 31.
- Workiva AI orchestrates agents: AT RISK; F&S agents GA Nov 30; orchestration GA Dec 17.
- Workiva AI in GRC: AT RISK; Customer Zero waits on a **named GRC product owner**.
- Runtime & Models — Agent runtime & LLM gateway: AT RISK; runtime waits on security review; LiteLLM cleared Nov 17; runtime GA Mar 31.
- AI Trust — guardrails, audit trail, EU AI Act: AT RISK; EU AI Act on track for Dec 2; audit trail EAP at risk.

### Key topics

1. **Path to Agent Studio GA — Missing capabilities.** Baseline: document-authoring, document-reading, global-search, KB-search, Wdata, MER. P0 next: create new docs (text, tables); edit docs/spreadsheets/presentations; tasking; find/read/build/maintain scripts; processes tools & processes assistant. Ask: other pillars (esp. **R&P**) must consider capacity to build these. Owner Deepak.
2. **Agent Studio GA — Scaling & reliability.** No timing concern for Deep Agent implementation mid-Jan (TPMO-1504). Must clear **RED-9011**. FYI.
3. **Agent Studio GA — Out-of-the-box templates.** New template submission process for CPX and SC; **17 templates** (up from 3), all validated. Next: grow library; push EAP/LA customers to go live on what works today vs debating gaps.
4. **UX optimization** — UX tech-debt backlog built by AI UX team; UX work linked to L2s, bugs, or new L2s; multiple-template interaction is priority. FYI.
5. **Agentic CRR** — estimation shown; open question: what do we want from AI & Automation short and long term? Discussion. Supports MER, Processes, CRR.
6. **Intelligent Builder EAP overview** — MCP: 5 returning orgs, goal 12 by 12/31; IB LA = 1 (Block), standalone+GRC = 4; OpenAI switched on org-wide 11/14, no calls yet; 8–10 orgs switched on; cap is 11 even if all return, so more standalone orgs lining up by ~12/4. Knowledge (wk of Nov 16): Marriott heavy (20+ queries), Bespoke heavy (15+), Citco/Disney/Desjardins light.
7. Metrics & metering overview (placeholder).

### Product reviews

None since Nov 11. Upcoming: Ask Knowledge Over Spreadsheets & Tables — C0 — Jackie Chen/David An — 12/3.

### Demo candidates

LD Feature Gating EAP — Dorette Vermeulen — emphasizes registering in the AI Feature Registry / governing AI features in prod — Now.

### L1 initiatives (Jira Nov 18)

- **Enabling Builders & Power Users** — PM Ian Craddock, ENG Amit Sethi, UXD Danni Engel, TPM Preston Scott-Hall. North star: **50% of Intelligent Builder EAP customers express willingness to pay by Dec 31.** L2s: MCP Apps in Claude & ChatGPT (GA Dec 31), MCP Write Tools (GA Dec 31), Capability Discovery (Q1 2027), Administer Agent Studio (Q1 2027), Data Provenance/DeepAgents (C0 Nov 30), Long-Running Agent Tasks (GA Dec 31), Large Knowledge Bases (GA TBD—pricing), Knowledge Over Spreadsheets (C0 Dec 1), Workiva in M365 Copilot (GA Mar 31), Workiva MCP GA (Mar 31); +8.
- **Agentic Workflow & Execution** — PM Kevin Walker, UXD Daniel Sunden, TPM Sarah Palumbo. North star: benchmark agent execution in Global Companion, grow QoQ from Q1 2027. L2s: Fast Model Adoption (GA Mar 31), Control the Context (GA Dec 17), Workiva AI Orchestrates Agents (GA Dec 17), Org Memory & Guardrails (Discovery), Chat History (GA Oct 28; cleanup), AI Sees Risks & Controls (C0 TBD), F&S Agents from Workiva AI (GA Nov 30), Deterministic Workflows/IWA (EAP Dec 31), Agent Service 2.0 Runtime (GA Mar 31), Reliable Graders (GA Mar 31); +2.
- **AI Trust** — PM Dorette Vermeulen, ENG Dheeraj Kumar/Nate Woods/Edward Turner, UXD Lauren Hilton, TPM Rob Carroll. North star: 100% AI features managed by control plane; EU AI Act compliance; 100% required AI actions visible for audit. L2s: AI Session Replay (C0 TBD), Sentence-Level Citations RP (not started), Agent Studio Linking (C0 Dec 31), Internal Audit Remediation (to do), Click-to-Verify Citations (C0 Dec 1), AI Activity Audit Trail (EAP Dec 15), AI Feature Registry & Gating (GA Dec 1), InfoSec Guardrails (GA Dec 20), EU AI Act Art. 50 (GA Dec 2).

## Review: Nov 11, 2026 (first A&A review) — "AI & Automation Pillar Review 11/10"

Source: https://docs.google.com/presentation/d/1c-RL4pwx4opJHByBWUI00F6dyWXlbU2BHbtr9Z3ghvI (last edited Rob Carroll). Older template (Milestones this quarter → Initiative overview & discussion → Product Review rollup & demos → Actions → Initiative status dashboard).

### Milestones Q4-to-date

- Chat History (TPMO-1279) GA by Nov 4, all regions; ~2 more weeks cleanup/acceptance.
- Agent Studio 0.1 (Intelligent Builder SKU) LA Nov 2; 3 IB Free EAP spots; next Agent Studio 1.0, paying customers Dec 23.
- AI Feature Registry & Release Gating (TPMO-1257) prod gate (warn) Nov 2; moves to blocking after 2+ week bake.
- Workiva MCP (TPMO-1316) EAP Oct 28–29: Block connected its own agent from docs, zero errors; all 5 orgs made successful calls.
- Workiva app for ChatGPT (TPMO-1317) submitted to OpenAI Nov 10; Legal approved, InfoSec approved w/ conditions.

### Initiative overview — risks & key decisions (KD)

- Agent Studio 1.1 (Nov 30) / 1.2 (Dec 23): guided building & capability discovery moved to Q1 2027 but plan still lists them in v1.1. Tool-type templates can ship this quarter; skill-file templates + long-running tasks wait on new runtime. **KD: re-baseline v1.1/v1.2 and whether 50-customer Dec 23 target holds.**
- AI-Managed Scripts: read-only tools in build; script search depends on Search team's new index; create/edit waits on InfoSec threat model (decision Nov 20). Risk: infra changes push writes to Q1. **KD: ship read-only tools alone if approval slips.**
- Intelligent Builder GA (MCP + Knowledge): **KD: separate MCP GA from Agent Studio & Knowledge → possible January MCP GA.** Risks: consumption pricing stalled; write tools lack draft/undo/sandbox.
- AI Usage Telemetry & Metering: Amplitude events continue; LLM-gateway metered events early Dec. Risk: 2027 consumption pricing on thin Q4 baseline; run-time recording unscoped and behind InfoSec (RED-9011).
- Agent Service 2.0 runtime: LangGraph + DeepAgents durable runs; sandboxed; provider guardrails & BYOK session storage on security exception. Risk: RED-9011 blocks deep agents in higher envs. KD: runtime go/no-go mid-Nov.
- LLM Gateway & ClearML: LiteLLM chosen Nov 3 with supply-chain controls; hardened build ~1 month out. ClearML not in prod (needs agent keys on plat, only CSRE can do; on hold to mid-Dec). Risk: Dec 1 target of 100% Agent Service calls via gateway → re-baseline.
- Workiva AI Orchestrates Agents: GA Dec 17 confirmed; V1 Agent Service endpoints still in Sandbox. Risk: new cost estimate & 30% checkpoint review open.
- Workiva AI Sees Risks & Controls: no GRC product owner. **KD: move to Q1 2027 if no owner named this week.**
- AI Trust — Systematic InfoSec Risk Handling: LiteLLM keeps guardrails on year-end path (Dec 20 GA). Risk: Needs Resourcing. KD: confirm resourcing.

### Q4 targets (status dashboard, Jira Nov 10 + 26Q4 Quarterly Plan)

- Runtime & Models: 100% of Agent Service prod LLM calls via gateway in every region by Dec 1. (TPMO-1227, 488, 487, 1231, 1107)
- Workiva AI: 100% prod Workiva AI traffic runs as an agent, hands off to right experience agent 99.9%. (TPMO-1398, 1278, 1396, 1399, 1277, 1279)
- Agent Studio: **50 customers by Dec 23, 120+ in Jan 2027** (from 25 IB SKU spots Nov 2). (TPMO-1504, 1288 [FE capacity short], 1285 [on hold → Q1], 1276, 1239, 1671)
- Knowledge/MCP/Tasking: **12 orgs calling MCP in 3 of last 4 weeks by Dec 31; >90% accurate Knowledge answers on tables.** (TPMO-1400, 1382, 1284 [Peer Benchmarking live end Nov], 1316, 1305, 1317, 710, 1455, 1456)
- AI Trust: >99% claims carry inline citation; EU AI Act disclosure/marking by Dec 2. (TPMO-1108, 1258, 1257, 805, 1261, 1624)

### Evolution between Nov 11 → Nov 19

Format moved to newer template (key efforts by solution table, key-topic slides with Where/Next/Ask). LiteLLM cleared Nov 17. Template count 3 → 17. ChatGPT plugin went live Nov 10. GRC owner still unnamed by Nov 19.
