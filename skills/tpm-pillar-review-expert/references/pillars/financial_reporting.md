# Financial Reporting Pillar

**Drive folder:** Pillar Reviews > Financial Reporting (2026 / 2027 subfolders) **Pillar leads:** Pete Marzullo (Product), Amit Sethi (Eng), Mike Vessella (UX), Ashley Guttormson (PMO/TPM) **Senior P&T leadership in the room:** Deepak Bharadwaj, Drew Morrell, Chase Klassen, Lynn Nagel, Julie Mathers

## Review: Nov 20, 2026 — "Financial Reporting Pillar Review | 11-20-26"

Source: https://docs.google.com/presentation/d/1LnPdW5t9CGPpMHpIvtOCF46gQwDj2kayMfV57IUYAR4 (last edited Ashley Guttormson) Previous review: Nov 3, 2026 (no open actions carried).

Agenda: Milestones since previous (~10m) · Key topics: Rollforward & Tie-Out (~30m) · Resource requests (~5m) · Product Review rollup (~5m) · Demo candidates (~5m) · Actions (~5m)

### Milestones since Nov 3

- Benchmarking Insights Agent (TPMO-375) — GA (US, EU, APAC) Nov 16. AI peer benchmarking vs configurable peer groups using SEC data.
- Audit Disclosure Checklist (TPMO-375/417) — C0 Nov 10; positive feedback, fixes made. Product Review Dec 1, targeting EAP Dec 7.

### Key topic 1 — Tie-Out Agent (TPMO-925), stage gate EAP

- EAP result: little/no value seen in current _Internal Consistency_ agent; accuracy and false positives drove a **failing UMUX-Lite score**.
- 10 user interviews since Oct 15 validated it: internal consistency is low priority; **historical (prior-period) balances and evidence tie-outs are highest priority**.
- Decisions/insights: reposition as "second set of eyes" for report confidence; **rebrand** (current branding rejected by market); evaluate GRC's **Evidence Analyzer** for evidence tie-out; clarify **Fact Repo**'s role.
- Next: research share-out w/o Nov 30; virtual jam UX/Eng/Data Science/PM Dec 8–10 for new MVP scope (historical via SEC filings, internal consistency, footing & crossfooting, reruns). Owner: Pete Marzullo.

### Key topic 2 — Roll-Forward & Prep (TPMO-382), horizon next quarter

- Where we are: EAP well past the initial Nov 30 estimate (estimate omitted C0 deferrals and production readiness). Three workstreams (C0 deferrals, Data Update Workflow, production readiness) larger than assumed. Needs new TypeScript scaffolding/routing and high-uncertainty spreadsheet updates in legacy systems.
- Options: (1) **AI Assisted Copy, then non-tagged data (Recommended)** — EAP mid–late Feb (current) / mid-Jan with resourcing; (2) Stay the course: date updates & HDRF — EAP mid-Q2 / late Q1 with resourcing; (3) Non-tagged data now — EAP unknown; (4) AI Assisted Copy then pause for Fact Repo — pushes roll-forward to 2028.
- Jam Dec 3 with Data Foundation.
- Asks: approve rebrand → take current capability to EAP/GA as "AI Assisted Copy"; commit to scoping non-tagged data roll-forward; resourcing: 1 Sr Engineer + 1 Sr Staff+ Engineer.

### Resource requests (requester Ken Mai, owner Drew, added 11/17)

- Sr-level Engineer — Group/Roll-Forward — New
- Sr Staff+ Engineer — Group/Roll-Forward — New
- Software Engineer x4 — Performance Reporting — Upcoming (Q1)
- (Comment thread: a UX request for Hana was removed — Mike Vessella staffed Mac McCormick with Hana.)

### Product Review rollup (Nov 3 → Nov 20)

- Benchmarking Insights Agent — EAP→GA — Kaylen Williams-Henry — Approved Nov 10
- Agentic 8-K Tagging — EAP→GA — Dave Winn — Approved Nov 10
- Auto 8-K Report Gen — EAP→GA — Kaylen — Dec 1
- Bring Your Own Checklist — C0→EAP — Kaylen — Dec 1
