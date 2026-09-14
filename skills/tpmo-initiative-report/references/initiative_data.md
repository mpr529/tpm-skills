# TPMO Initiative Reference Data

This file contains the hand-curated `overview` and `tableSummary` fields for all 21 active
TPMO initiatives. These are stable descriptions that should NOT be overwritten from Jira —
they have been reviewed and edited for clarity and conciseness.

When refreshing the report, only `statusUpdate` and `epics` should be pulled from Jira.
All other fields come from here.

---

## GRC — Governance, Risk & Compliance

### TPMO-161 — GRC Core

- **owner**: Shannon Harder
- **tableSummary**: Foundational GRC platform enhancements covering audit readiness, controls testing, process documentation, and core architecture across CM and AM.
- **overview**: Foundational platform investment across GRC capabilities including audit readiness, controls testing, assurance workflows, flowchart tooling, and core architecture improvements for Controls Management and Audit Management.

### TPMO-205 — GRC MCP

- **owner**: Shannon Harder
- **tableSummary**: Connects GRC data products to Claude via Model Context Protocol, enabling AI-powered GRC workflows for external customers and internal developers.
- **overview**: Connects GRC data products to Claude via Model Context Protocol (MCP), enabling AI-powered GRC workflows. Covers external MCP support, the MCP framework, agentic developer enablement, and GA production readiness.

### TPMO-192 — Graph GRC

- **owner**: Shannon Harder
- **tableSummary**: Graph-based data architecture for GRC, improving relationship modeling and traversal across compliance and risk entities.
- **overview**: Graph-based data architecture initiative for GRC that enhances relationship modeling and traversal across GRC entities, enabling more complex compliance and risk workflows.

### TPMO-40 — Next Gen Migration

- **owner**: Michelle Bernardon
- **tableSummary**: Guides customers through upgrading to the GRC Next Gen platform, targeting 8–10 customer migrations in 2026.
- **overview**: GRC Next Gen platform upgrade and customer migration initiative. Targets 8–10 customer upgrades in 2026 with dedicated migration tooling for audit templates, business hierarchy, and cohort management.

### TPMO-39 — Risk Management

- **owner**: Roshan Mehta
- **tableSummary**: Expands Workiva's Risk Management product with new capabilities for enterprise risk assessment, scenario analysis, and disclosure generation.
- **overview**: Expands Workiva's Risk Management product with enterprise-grade capabilities including enhanced risk methodology, intelligent risk insights, risk owner engagement, scenario analysis, and disclosure generation. RME MM GA launched 3/31/2026.

### TPMO-38 — Audit Management

- **owner**: Rebecca Banach
- **tableSummary**: Delivers Audit Management up-market capabilities including audit reporting, planning, intelligent tooling, and production readiness. Target sales availability 8/1/26.
- **overview**: Delivers Audit Management up-market capabilities including audit reporting, audit planning & resource management, tailored projects, and intelligent planning. Currently at-risk stable due to Controls Management up-market priority shift.

### TPMO-37 — Controls Management

- **owner**: Lilli Newman
- **tableSummary**: Delivers Controls Management Standard (CM UM) with control self-testing, business context, and production readiness. Target sales availability 6/1/26.
- **overview**: Delivers the Controls Management Standard, enabling organizations to define, manage, and test controls within Workiva GRC. Includes control self-testing, business context for assessments, and production readiness. Target: CMS Up Market sales availability 6/1/26.

### TPMO-41 — Authorization 2.0 GRC

- **owner**: Brock Bell
- **tableSummary**: Delivers custom roles, single role per user, and policy-based access control (PBAC) for enterprise GRC permissioning. Q2 MVP at risk.
- **overview**: Delivers custom roles, single role per user, and policy-based access control (PBAC) for enterprise GRC. Currently at risk for Q2 MVP deadline due to parental leave and competing priorities. PBAC discovery is underway.

---

## Sustainability — Sustainability & Regulatory Reporting

### TPMO-80 — Regulatory Compliance

- **owner**: Chad Conte
- **tableSummary**: Delivers 2026 regulatory content updates and new filing capabilities including Japan XBRL, Finland 2026, and auto-schedule of investments.
- **overview**: Delivers 2026 regulatory compliance capabilities including Japan XBRL (EDINET), Finland 2026 filing support, automated schedule of investments, and annual regulatory content updates to keep the platform current with global requirements.

### TPMO-36 — Sustainability AI Report Generator

- **owner**: Jessie Knowles
- **tableSummary**: AI-powered sustainability report drafting for ESRS users, with Phase 1 EAP targeting November 2026 and a demo subset ready for Amplify.
- **overview**: Builds an AI-powered sustainability report generator supporting ESRS and future global frameworks. Phase 1 EAP (November 2026) covers document-first drafting, AI-accelerated onboarding, narrative authoring, and data integration for Simplified ESRS users.

### TPMO-28 — Multi-Entity Reporting

- **owner**: Ashley Guttormson
- **tableSummary**: Enables reporting across multiple legal entities with Entity 360, MEMO, FSA, and integrated workflow management. MEMO EAP targeting July 2026.
- **overview**: Enables multi-entity reporting with Entity 360 (in EAP), MEMO (EAP July), FSA (EAP Q4), and integrated workflow management. Architecture decision finalized; UX directional vision nearing completion before technical planning continues.

---

## Platform & Infrastructure — Reliability, Security & Scale

### TPMO-44 — Reliable and Seamless Experiences

- **owner**: Kevin Martinez
- **tableSummary**: TypeScript rewrite targeting <2s load times for Landing & Files and <6s for R&P, backed by SLO-based production readiness monitoring.
- **overview**: TypeScript rewrite targeting <2s load times for Landing & Files (60% improvement) and <6s for R&P (40% improvement). Drives adoption of Workiva's production readiness framework with SLO-based on-call alerting. Engineering is well-staffed.

### TPMO-50 — New Data Centers — Canada

- **owner**: Rick Maples
- **tableSummary**: Stands up Canadian data center infrastructure for data residency compliance, targeting July 1, 2026 go-live with deployment story completing early June.
- **overview**: Stands up new Workiva data center infrastructure in Canada to support data residency requirements. Deployment story forecasted to complete early June, providing buffer ahead of the July 1 go-live. Risk of missing date has been greatly reduced with CSRE resourcing added.

### TPMO-49 — Observability Consolidation & Enhancement

- **owner**: Zach Cullen
- **tableSummary**: Datadog migration now 75% complete. SLO migration done, New Relic AWS/K8s integration turning off 5/15 to reduce ingest by 50%.
- **overview**: Consolidates observability tooling via Datadog migration (75% complete as of 5/8). SLO migration is 100% complete. Turning off AWS and Kubernetes data in New Relic on 5/15 to reduce monthly ingest by 50%. RUM instrumentation in progress for enhanced frontend observability.

### TPMO-51 — Least Privilege for Infrastructure

- **owner**: Zach Cullen
- **tableSummary**: Implements least-privilege access across Workiva infrastructure. SRE InfEng role deployed; Super Admin AWS access moving behind break-glass on 5/13.
- **overview**: Implements least-privilege access controls across Workiva's infrastructure. SRE InfEng role deployed and in soft-rollout. First draft of Least Privilege Framework for Cloud Entitlements published. Super Admin AWS Production access moving to break-glass on 5/13, addressing the CapitalOne requirement.

### TPMO-48 — Security Product Initiative

- **owner**: Jacob Moss
- **tableSummary**: IronCore BYOK migration underway (EOH1 2026 deadline); H2 plans incomplete. Includes HYOK, enhanced audit logs, and multi-IDP support.
- **overview**: Delivers BYOK enhancements via IronCore migration (EOH1 2026 deadline), enhanced audit logs, multi-IDP support, and HYOK capability. Several integrator teams are tracking behind H1 2026 but ahead of Baffle contract expiry. H2 plans still being finalized.

---

## Product Experience — Platform UX & Core Product

### TPMO-43 — Panels and Toolbars

- **owner**: Jenna Smith
- **tableSummary**: Modernizes platform toolbar into a Menu Bar and Quick Action Bar; transitions Dart to TypeScript/Unify; adds AI Command Palette. Executive alignment secured.
- **overview**: Modernizes the platform toolbar from a legacy ribbon into a Menu Bar and Quick Action Bar. Transitions WebSkin Dart to TypeScript/Unify, addressing ~34% of platform accessibility issues. Adds an AI-driven Command Palette. Executive alignment secured after live demo.

### PRG-165 / TPMO-47 — Bring Your Own Font (BYOF)

- **owner**: Michael Liss
- **source**: Use PRG-165 for description and status update. Use TPMO-47 for epic links.
- **tableSummary**: Enables customers to upload licensed font files to Workiva, reducing $2.8M in projected 2026 font costs and eliminating InfoSec and Legal compliance gaps.
- **overview**: Enables customers to upload their own licensed font files to Workiva, eliminating ~$2.8M in projected 2026 font costs and addressing InfoSec/Legal compliance requirements. Three phases: (1) build end-to-end BYOF capability, (2) stop expense growth for new fonts, (3) migrate existing customers to reduce Monotype spend.

### TPMO-35 — Project Meridian

- **owner**: Oren Gaville
- **tableSummary**: Governs Workiva's shift to unified application data architecture using the GRC-built Evergreen service, supporting FSA and Unified Sustainability launches.
- **overview**: Internal cross-team program governing Workiva's shift from decentralized to unified application data architecture using the GRC-built Evergreen service. Post re-kickoff, currently defining cross-solution working standards and foundational architecture components to support Financial Statement Automation and Unified Sustainability.

---

## AI & Intelligence — AI Platform & Intelligent Products

### TPMO-30 — AI Platform

- **owner**: Preston Scott-Hall
- **tableSummary**: Builds Workiva's AI platform foundation (Intelligent Orchestration), including Agentic Chat GA on May 1 and the agent factory for team deployments.
- **overview**: Builds Workiva's AI platform foundation via Intelligent Orchestration. Two parallel efforts: (1) migrating Workiva AI chat to the agent-service (Agentic Chat / Intelligent Companion 1.0 GA set for May 1) and (2) hardening the agent factory and enabling teams to deploy to higher environments.

### TPMO-32 — Intelligent Finance

- **owner**: Ashley Guttormson
- **tableSummary**: AI-powered finance capabilities including benchmarking insights, tie-out, and rollforward — all targeting July 2 EAP. XBRL Agents in PS evaluation.
- **overview**: Delivers AI-powered finance capabilities: Benchmarking Insights, Internal Tie-Out, and Rollforward — all targeting July 2 EAP. XBRL Agents are in PS evaluation. A UX vision for AI on the Workiva platform has been established and the Intelligence Pillar is delivering against it.
