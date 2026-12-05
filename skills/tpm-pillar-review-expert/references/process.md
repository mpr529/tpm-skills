# How Pillar Reviews Work (P&T operating model, Q4 2026)

## Purpose

Biweekly (~60 min) forum where each P&T pillar's leads (PM, Eng, UX, TPM; sometimes Solution Owner) bring **decisions, risks, resourcing asks, and trade-offs** to senior P&T leadership. Not a status readout — Chase/Deepak repeatedly push to use it to make trade-offs and reprioritize roadmaps ("that's the whole point of these conversations"). Lynn: "this is our only forum for visibility" into initiative roadmaps. Product Reviews (stage-gate decisions on product quality) are a **separate** forum; their outcomes roll up into the pillar review. GTM/launch planning is a separate working group (Lynn, Nov 4).

## Senior P&T leadership in the room

Deepak Bharadwaj (CPO/leader; PM side), Drew Morrell (engineering leader), Chase Klassen (Chief of Staff to CEO), Lynn Nagel (Product Ops / Outbound PM / P&T Ops product lead), Julie Mathers (UX/Design leader), Clay Stanley (listed on most rosters; Product lead for Customer Trust & Assurance). Julie Iskow (CEO) is not in the room but receives escalations (e.g., CRR plan share-out Nov 20).

## First round (all "first pancakes", Nov 2026)

| Pillar | Date | Ran it |
| --- | --- | --- |
| Financial Reporting (FR) | Nov 3, Nov 20 | Pete Marzullo / Ashley Guttormson |
| Sustainability (SM) | Nov 4, Nov 23 | Jason Erickson / Annalee Bloomfield |
| Platform Operations | Nov 5 | Nick van der Merwe (Rick Maples PMO) |
| Reports & Productivity (R&P) | Nov 10, (Nov 17/24 deck, no recording) | Joel Barbour / Ryan King |
| Frameworks (FW) | Nov 11 | Jacob Moss |
| AI & Automation | Nov 11, Nov 19 | Rob Carroll |
| Data Foundation (DF) | Nov 12 | Matt Keefer |
| P&T Operations | Nov 20 | Mike Robbins |
| Information Security | folder exists, no review yet | — |
| Next known: Frameworks Nov 25; Sustainability Dec 2 & Dec 16 (draft agendas). |

## Templates (evolution)

1. **Running Agenda & Notes doc** (Jason Erickson, Oct 20) — one Google Doc per pillar, tab per session; AI prepares ~3 days before, TPM reviews, pillar leads trim ~1 day before and send pre-read; AI drafts notes/actions/decisions from transcript after; leads confirm. IDs: R-### risks, A-### actions, D-### decisions; cite a source for every AI-filled value, else blank. Session status: AI draft ready → Reviewed by TPM → Pre-read sent → Held → AI notes drafted → Notes final. Monthly topics: Launches/Usage/Adoption (1st session of month), Pillar KPIs (2nd) — KTLO %, non-initiative %, DORA, CSAT/SolSat. Source: https://docs.google.com/document/d/1HI-5bFOK163c6Kw4OwGebTiMFj0-9A38wqqZo1o0cVs
2. **Early deck format** (Nov 3–11): Milestones → Prior actions → Initiative overview & discussion (Highlight / Milestone / Risk, Blocker & Key Decision table) → Product review rollup & demos → Actions → Initiative status dashboard. "Optional Pillar Review Template" deck (Ryan King): https://docs.google.com/presentation/d/1co8vyh8pv_JVRF7NGPeD-tjt-n5PUZAcbNtssB1YWD4
3. **Standard deck (from ~Nov 12)** — generated with AI (tpm-pillar-review-deck skill pattern):
   - Cover: pillar leads + senior leadership + Session ID ("[Pillar] YYYY-MM-DD")
   - Agenda w/ timings
   - **Shipped / Milestones since last review** (stage gates C0/EAP/GA with data or feedback, or "pending")
   - **Board Roadmap Check** (DF) — what's on the monthly BoD update vs current status & recommended action; plus **Key efforts not on BoD update**
   - **Key efforts by solution** (A&A) — status / now / next
   - **Last review's actions** (Done / In progress / Blocked / Dropped)
   - **Key topics (~30 min)** — each slide: WHERE WE ARE · OPTIONS (recommended first) · ASK OF LEADERSHIP · Owner · Related L2 · Time horizon (Now / Next quarter / Next year)
   - **Resource requests** table (request, initiative, functional area, requester, owner, date, status) — FR
   - **Product Review rollup** (from Product Review Sign-Up Sheet: capability, gate, presenter, decision & outcome, date) + upcoming
   - **Demo candidates for All P&T Product Reveals** (added "per Chase" Nov 3)
   - **Today's actions** (owner + due date; "next review's action check reads this slide")
   - **Appendix: L1/L2 hierarchy** — one slide per L1 with PM/ENG/UXD/TPM, north star metric, L2s + Q4 status, **30-day allocation %** (from P&T KPIs dashboard work-days-by-initiative; added after Chase asked for capacity overlay Nov 10)
   - Trial: **"Asks of Frameworks"** slide — committed asks from other pillars vs need-by and cone-of-probability forecast (Frameworks Nov 25 draft)
4. Pillars still deviate: PlatOps used Jira-generated L1/L2 cards; P&T Ops used initiative-by-initiative vision/north-star/status; R&P Nov 10 custom; Frameworks Nov 11 had no deck at all.

## Stage gates & vocabulary

Problem Discovery → Solution Discovery → Development → **C0 (Customer Zero)** → **EAP** (early access) → **Beta/LA** (limited availability) → **GA**. Product Reviews decide gate advancement. UMUX-Lite = usability/value score expected before GA (Lynn: someone tried to go to GA without it). L1 = Initiative (TPMO-xxxx), L2 = Capability, L3 = line item in plan of record. KTLO = keep the lights on. Continuous planning vs quarterly planning (Q1 2027 planning starts early Dec). Bets = time-boxed teams (e.g., Software Factory, Amplify bets) — being revamped (Charles + Shankar) to include TPM/PM/UX and require a resourced home team before starting. New operating model: capabilities owned by pillars; cross-pillar dependencies go through planning, not back channels.

## Recurring leadership expectations (what "good" looks like)

- Bring a decision with options and a recommendation; say what you need from leadership. No-ask slides are fine if flagged FYI.
- Every launch row carries data/feedback or says "pending"; check adoption/KPIs after shipping (Jason, Deepak asks for UMUX-Lite).
- Quantify: definitions + metrics (Amit), capacity/allocation (Chase), LOE + trade-offs (Deepak).
- Escalate early — "I'd rather know now than on December 1" / "don't wait until the last minute" (Chase).
- Put work in Jira with P0/P1; if owners don't prioritize, log as risk/blocker so pillar reviews can reprioritize (Deepak).
- Pre-reads the day before; decks often finished minutes before (Rob: "this is your pre-read").
- Ship incremental value ("X becomes X−Y, get it out there" — Deepak; "release incrementally" — Drew).
- Special guests: bring the cross-pillar owner into the other pillar's review to make trade-offs (A&A → R&P on Agent Studio capabilities).

## Drive locations

- Pillar Reviews folder (shared drive): https://drive.google.com/drive/folders/1bw-jLnkvjhmcYocpqzrEtK_UOv7qaB3W — subfolders per pillar, each with 2026 / 2027.
  - AI & Automation 1eGoZgUKbkeHUDpo8a-HRS2YPy-p9rr0l · Data Foundation 1IEJE_tX9h5OJPrwnkIUw1VXwJhijpzhc · Financial Reporting 1lbY_4dlm8DSrNF3nhX_W2P18AB7CTQf1 · Frameworks 1VaR0jhCXUGd1OrleQGQ5vEixjZOulY2C · Information Security 11aESb76K3IYRVn1yGyiv1AOHSy_k3Apv · P&T Operations 1zMy7r14CnADPf-ug28-TtqaZUlvJJx2E · Platform Operations 14l_HyTTJ-zcfZB7KQrJBL9dWGi6bHj6x · Reports & Productivity 1-GHg206X0PKFczbaMIvr7dxf94TMuxkT · Sustainability 1f-GS8QY1fRVuD0HkdK0B_SYvrVny8z6_
- Recordings + "Notes by Gemini" (transcripts) titled **"Pillar Review - <PILLAR> - YYYY/MM/DD HH:MM PST"**, owned by Deepak, shortcuts in Chase's "(recurring)" folders. Pillar codes in titles: FR, SM, Plat Ops, R&P, FW, AI & Automation, DF, P&T Ops.
- Related but separate: "Product Reviews - <Pillar(s)> - …" recordings (FR, Sustainability, AI & Data, Reports & Framework).
