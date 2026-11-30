# Platform Operations (PlatOps) Pillar

**Pillar leads:** Dave Eickelberg, Nick van der Merwe, Rick Maples. Additional attendees: Eric Anders, Mike Salem. **Senior P&T leadership:** Deepak, Clay, Drew, Chase, Lynn

## Review: Nov 5, 2026 — "PlatOps Pillar Review 20261105" (Session ID PlatOps 2026-11-05, 1:35pm CT)

Source: https://docs.google.com/presentation/d/1-UJexuJr98jRC-w0pk1N2c7NiiJ70nxOLaVZvu72LoM (last edited Rick Maples). Format: Jira-generated L1/L2 status cards. Session status tracker on cover: "AI draft ready · Reviewed by TPM · Pre-read sent · Held · AI notes drafted · Notes final". Monthly topic: Pillar KPIs · Pillar Priorities. Agenda: L1 update (Customer Trust & Assurance) · Non-initiative L2s · Next up/Discovery · PlatOps execution/prioritization (Data Driven Delivery) · Open discussion.

### TPMO-1444 Customer Trust & Assurance (owner Zach Cullen; Product Clay Stanley; Eng Nick van der Merwe)

- **TPMO-1262 FedRAMP Vulnerability Management — AT RISK** (Colby Natale; eng Eric Anders, product Tim Jensen). GA **12/7/2026**. Vendor **Right Skale**: process changes (PM to give ETAs per workstream; devs stop reassigning tickets to Workiva, create blocker tickets instead). Workstreams 2 & 3 behind; Workiva-side blockers being resolved. Internal groups (Eng, BT, BTR, PlatOps) foresee no issues by Dec 7.
- TPMO-345 Platform Disaster Recovery — on track (Zach Cullen; eng Jordi Polo Carres). Q4: per-datastore restoration SOPs (4 of 5; DocumentDB in progress), activation & comms automation (w/ Crisis Comms, SSE), per-system restoration standard (Principal+ Nov 18; AI skills to generate compliant procedures). EAP/GA 12/31.
- TPMO-346 Human Least Privilege AWS Prod / AWS & K8s PAM — on track (eng Jason Bennett, product Steven Osborne). Rescope admin roles (InfoSec, O11Y done; 5 remaining); move Okta→role mapping into AWS Identity Center; **AWS accounts with active root users 9 → 1**; 5 entitlement-reduction standards agreed.
- TPMO-1793/1794/1795 (Human LP Dev, System LP Prod/Dev), TPMO-873 Multi-cloud human LP (GCP, Azure, Snowflake) — not started.
- **TPMO-1548 Mythos Remediation** — scoping (Jenny Gibbs; eng Eric Olson). Budget up to **$50K/month** first few months, then $5–25K/month. skaardb retro Oct 26 (asks: override Mythos severity, secrecy-vs-access guide, track "PR merged" vs "fix deployed"); IAM/GRC retro Nov 19. Risks: **FedRAMP NTC-0014 (mandatory Dec 7)** requires internet-reachability & exploitability in severity rubric; manual validation won't scale past first 5 repos.

### Non-initiative L2s

TPMO-347 GES 8.0 upgrade (on hold; deprioritized for FedRAMP & MCP; restart sprint 11/9; GA 12/28); TPMO-1756 cold storage for logging pipelines (done 10/19); TPMO-1755 Monorepo support (in progress; legacy UI cleanup for RMConsole; Teresa Revious).

### Next up / discovery (Continuous Planning via PlatOps GitHub roadmap board; opportunity → discovery → prioritization → Eng Leadership sign-off)

DISA IL-4 / FedRAMP High availability (Nick van der Merwe); Continuous Profiling (Tyler Rinnan); Kubernetes ingress (nginx) deprecation (Matthew Schlue); FinOps automated reporting/forecasting/anomaly detection (Matthew Schlue); CD Modularization (Steven Osborne).
