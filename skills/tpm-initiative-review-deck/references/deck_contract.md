# Deck contract

The agent instructions are in [SKILL.md](../SKILL.md). This file is the slide, field and naming contract that `scripts/slides_requests.js` implements.

## Naming

| Thing | Value |
| --- | --- |
| Review title | `<KEY> Initiative Review <YYYY-MM-DD>`, the date the deck was generated |
| Drive file | The same title, a Google Slides deck created in the Drive folder the user gave |
| Slide footer | `<KEY> Initiative Review · Generated <YYYY-MM-DD> · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira` |
| Previous-deck lookup | Newest Drive file named `<KEY> Initiative Review <date>` dated before today |

Drive folder: supplied by the user with the key (`https://drive.google.com/drive/folders/<FOLDER_ID>`); there is no default folder.

## Hierarchy

| Term | What it is |
| --- | --- |
| L1 | The Initiative the user named. |
| L2 | An Epic linked from the L1 by the `Contents` link ("is made up of"; the Epic is the `inwardIssue`). |
| L3 | Delivery epics under an L2. Never fetched and never given a slide. |

## Jira fields

Resolve each field by name with `jira_get_fields`. Use the fallback id only when the name is missing or matches more than once, and say which fallback was used.

| Use | Name | Fallback id |
| --- | --- | --- |
| Status narrative | `Status Update`, else `Narrative Update` | `customfield_24320` |
| Health | `Program Status` | `customfield_37121` |
| L2 engineering manager | `Engineering Manager` | `customfield_39720` |
| L2 product manager | `Product Manager` | `customfield_39721` |
| L2 UX designer | `UX Designer` (optional) | `customfield_26220` |
| L2 UX researcher | `UX Researcher` (optional) | `customfield_39722` |
| EAP date | `EAP Date` | `customfield_39724` |
| GA date | `GA Date` | `customfield_39725` |

Request these plus `summary`, `status`, `assignee`, `description`, `issuelinks`, `labels`, `updated` on every issue. Description headings read by the extractor: `Blockers`, `Elevated Risks & Issues` (L2 and L1), `Review Deck Groups` (L1 only; see [Review groups](#review-groups)), and the leads headings `TPM Lead`, `Product Lead` on an L1 and `Product Manager` on an L2, `Engineering Lead`, `UXD Lead`, `UXR Lead` and `UX Designer`. The retired `PMO Lead`, `UX Lead`, L1 `Product Manager` and L2 `Product Lead` headings are not read. When one still holds a name and its role comes out blank, the extractor prints a warning naming the ticket and the heading to rename it to. The Customer Zero (CO) date comes from the `Customer Zero Date` heading on each L2: an ISO date, a quarter such as `2026-Q4`, `N/A` or `TBD`. The People column lists every known role in this order: PM, EM, Eng (engineering lead), UX, TPM. PM and EM come from the fields. UX comes from the optional UX fields, else the `UXD Lead`, `UXR Lead` and `UX Designer` headings in the description. Eng comes from `Engineering Lead`. TPM is the Jira assignee, and the `TPM Lead` heading is read only when the ticket has no assignee, as the Jira templates say. On the L1, `leads.pmo` follows the same rule. Jira fields win over headings. EAP and GA are the Jira date fields; when a field is empty, a date written under the `EAP Date` or `GA Date` heading, with or without trailing text, or in a panel of that name (a date on the heading line itself, such as `h2. EAP Date: 2026-11-15`, counts; otherwise the first line that starts with a date wins, and text after the date is ignored: `2026-11-15`, `11/15/2026` or `Nov 15, 2026`). Struck-through text such as `-2026-10-01- 2026-11-15` is dropped first, and a line that still holds two dates, such as `2026-10-01 (slipped to 2026-11-15)`, is skipped is used instead. A Jira field that is not a date (a quarter, text or an object) also falls through to the description. A quarter, Yes, No, TBD, a month with no day or a day with no year is not a full date and is left out, so the extractor never guesses a year. A role with no value (blank, `TBD`, `N/A`, `None`, or nothing) is left out. A `[~user]` mention is converted to `First Last`. A Status Update's date is the bracketed date that starts it, such as `[10/28/26]` or `[11/02/2026]`. Treat `N/A`, `None`, `TBD`, `-` and a blank section as empty.

## Review groups

Grouping is opt-in per initiative. An L1 opts in with a `Review Deck Groups` heading (any level, `h1.` to `h6.`) or a `{panel:title=Review Deck Groups}` panel in its description, one bullet per group in the order the deck shows them:

```
h2. Review Deck Groups

* oe-track-unify-v2 | Unify v2 for the agent-first apps | FEF owns. Built for the agent-first apps first.
* oe-track-unify-v1-adoption | Unify v1 adoption: contributing | Other pillars own these L2s and their health.
```

Each line is `* <jira label> | <heading> | <one-line description>`. The label is a Jira label (no spaces), matched to each L2's `labels` without regard to case; the description is optional. An L2 joins the first listed group whose label it carries. Up to six groups are read. Headings are cut to 40 characters. In the status table the L2 count is always on its own line under the heading; a heading over 34 characters wraps, and its row is planned three lines tall so the Moved table still clears it and descriptions to 120, with a warning, so they fit the slide title, the line under it and the status table. "Other" is reserved for L2s with no group label. The extractor warns, and carries on, for:

- a line it cannot read;
- a repeated label or a repeated heading (the later line is skipped);
- a heading named "Other" (skipped);
- a seventh group;
- an L2 with labels for two groups;
- a group no L2 carries;
- an L1 that mentions Review Deck Groups but not as a heading or panel.

When no L2 in the input has a `labels` field at all, it warns once that the fetch left `labels` out, instead of warning for each group. Without the heading the deck is built as before, and the agent may still author `groups` as label rows; with it, authored `groups` are refused.

## Slide order

1. **How to use this deck.** Static text, the same on every initiative. Says the review is a conversation and the deck gives everyone the same picture first. Two columns: what is read before the review (Status in 60 seconds, Capability health, Risks that span capabilities, and Cross-team asks when the deck has one; everyone reads these ahead, and questions, updates and new action items on them are still discussed in the meeting) and what is discussed in the review (In the leads' words, Last review's focus when there is one, Next 2 weeks, Coming up). Two blocks say what initiative leads do before the review (fill the yellow bracketed boxes, confirm each yellow draft by clearing its fill or edit or delete it) and what pillar leads do (read the pre-read sections; come with questions or decisions, not a request for a walkthrough). Capability health can run several slides, so the text names sections, not slides.
2. **Status in 60 seconds.** A pre-read: the kicker ends in "PRE-READ" and a purple tag reads "PRE-READ - before the review". The Capability health slides, Risks that span capabilities and Cross-team asks carry the same tag, so the pre-read sections are easy to spot. Initiative name, health pill, leads line, three bullets (Slipped, Landing, Watch; a bullet with several items shows each on its own line), L2 health counts, and a "Moved since" table (up to 3 rows; Slides pads table rows, so a fourth would run into the footer and wordmark). When the L1 defines review groups, the bullets and the health card give way to one Slipped line and a group table: one row per group (with "Other" last), the group's L2 count, its On track, At risk, Critical, Not started and Done counts in fixed columns (a zero shows on white; a No health column for in-progress L2s with no health set appears when any group has one), and the authored Landing and Watch for that group. The "Moved since" table moves down to clear it.
3. **Capability health, needs attention.** Every Critical, then every At Risk capability, with a Status and why cell (status, reason tags, one or two sentences). Six rows per slide; more rows continue on another slide. With none, one line says so.
4. **Capability health, everything else.** In progress, then not started or on hold, then Done or Closed. When the L1 defines review groups, each group gets its own slide, in the L1's order, titled with the group heading and its one-line description under the title; a group that does not fit continues on another slide titled "<heading> (continued)", rows the needs-attention slide already shows are left out, a group with no other rows has no slide, and capabilities with none of the labels come last under "Other". Otherwise, with authored `groups`, each group has a label row and the order applies within it; a page that starts inside a group repeats its label with "(continued)", and a label never ends a page. Every other body row on the capability health and group tables is gray (`#EEEEEE`), restarting in each table; cells with a health or yellow fill keep it. Up to five rows per slide, spread evenly across the slides; a group label row counts toward the five. This slide uses the same column grid as the needs-attention slide: Capability, Health, Status and why (with a one-sentence note from `status_notes`), People, CO, EAP, GA, Updated. Done and Closed capabilities never appear on Needs attention, whatever their health says.
5. **Risks that span capabilities** (1 to 5 themes): issues that only show up across the L2s, such as shared capacity, a dependency chain, a date pile-up, or green work that depends on at-risk work. Tickets appear as `Name (KEY)`, never as a bare key; the reference line above each theme title lists up to three `Name · number` entries. The third column is "Mitigation / question to raise": the leads' stated plan, a question to raise, or both. 5a. **Risks in Heads Up** (only when the initiative is enrolled in Heads Up and `--heads-up` was given; a pre-read). The initiative's own risks and the open capability risks raised to L1, most urgent first, at most five rows: risk ID (links to the risk in Heads Up), what could happen with MATERIALIZED, RAISED TO L1 and UPDATE DUE flags, where it sits (initiative or capability), priority, status and next step. A line under the table gives the open, raised, materialized and High counts, then two separate links split by plain text: "Open in Heads Up" (the initiative in Heads Up) and the Jira key ("· Jira: TPMO-1"); "N more on this view" comes first when rows were left out. Values come from the ledger, so nothing is italic or yellow. The slide says "No open risk is raised to L1…" when there are none. Without Heads Up data the slide is absent and the cross-capability slide says "Risk tool: not connected."; for an initiative that is not enrolled it says so. Each Critical or At Risk reason on the needs-attention slide ends with "In Heads Up: R-0042" or, when no open risk matches, turns its Status and why cell yellow with "[Not in Heads Up yet: log it there, or delete this reason]" (five rows a slide with Heads Up data). On the cross-capability slide each theme also shows how it relates to the ledger: "In Heads Up: R-0042" (linked) when it is already logged, or a yellow bracketed box "[Not in Heads Up yet: log it there, or delete this theme]" when it is not. Each capability with open Heads Up risks also gets a blue count line in its first cell on the capability health slides ("Heads Up: 4 open · 1 High · 1 raised to L1"), linked to that capability in Heads Up. Selection rules and links: [heads_up.md](heads_up.md).
6. **Cross-team asks** (only with `--asks`). A pre-read with the purple tag. One table of up to 6 rows, red and orange flags first: We need or Asked of us; the ask (its dependency ticket linked, the list's Dependency text trimmed to 70 characters or `ask_short`, and its list row); the L2 it serves; the asking pillar and the team asked; need-by; the list status with the ticket's Jira status; the flags; and a yellow "Talking point · draft" cell for each red or orange flag. Red: NOT COMMITTED, DEFERRED, PAST NEED-BY. Orange: FLAGGED, NOT STARTED, NOT COMMITTED YET, RE-CONFIRM. Other flags are plain text. A bracketed prompt asks the leads to bring what slips and the decision they need. A footnote links the asks list and counts hidden, completed, other-initiative and label-only asks. With no asks, one line says so. The rules are in [cross_team_asks.md](cross_team_asks.md).
7. **In the leads' words.** A line at the bottom nudges initiative leads to draft their answers before the review. Four fixed prompts with an answer box and up to four draft lines each: Biggest concerns right now, Questions we can’t answer yet, What we need from pillar leads, FYI, no action needed. Decisions needed from pillar leads are drafted under What we need from pillar leads.
8. **Last review's focus** (only when a previous deck exists). Type, focus from the previous review, outcome (Done, Partial, Not done, Dropped, [Confirm]), and what happened.
9. **Next 2 weeks.** "Where will your focus be in the next 2 weeks?" with a lead prompt and up to 6 rows (Slides pads table rows, so more would run into the footer) of Type, When, Likely focus, Who. A carried row ends with `[Carried over]` or `[Carried over Nx]`.
10. **Coming up.** One to three month columns of dated milestones with AT RISK and DEMO? tags. DEMO? appears only where a status update names a demo.

## Template markers

Everything a lead has to resolve is marked the same way, so nothing is left behind by accident:

- **Yellow fill** (`FFF1BF`, a tint of the brand orange) on bracketed boxes, on the "confirm or delete" draft boxes of the leads' words slide, on the "Likely focus" cells of the next-2-weeks table, on the "Talking point" cells of the cross-team asks table, on an ask cell whose Dependency is blank on the list, and on `[Confirm]` outcomes. Each is one shape or table cell, so finalize can clear each fill.
- **A purple `TO DO` tag** at the start of each bracketed box and each draft box.
- **A "Before you send" box** on the intro slide, itself a yellow `TO DO` box.
- **Speaker notes** on the intro slide (`speaker-notes.json`, written next to the batches) that say how to clear the material with the skill's finalize mode.

Finalize mode (`scripts/finalize_deck.py`) first checks the title and a footer marker (exit 4 on a deck that is not an initiative review), then clears the yellow fill and dashed outline on drafted boxes and cells (a bracketed box stays yellow), drops every `TO DO` tag and the "confirm or delete" line, deletes the intro note and rewrites the footer clause and the "· draft" column labels. It never deletes or rewrites text, and it leaves text that starts with `[` untouched. What it cleared without a sign-off and any bracketed text left are reported in the chat reply, not in the deck.

## Links

Every Jira key printed on a slide, in a text box or a table cell, links to its issue. The extractor reads the Jira host from the initiative's `self` URL and writes it to `jira_base_url`. If the extract has none, the builder uses the `JIRA_BASE_URL` environment variable, and with neither it prints plain keys. No host is hardcoded in the skill. The builder adds the links; authored text holds plain keys.

## Reason tags

`CAPACITY` (engineering availability), `DATE SLIP` (committed date moved), `DEPENDENCY` (waiting on other work), `DECISION` (a decision or owner is not in place), `EXTERNAL` (customer or partner), `SCOPE` (requirements open). A capability takes one to three tags.

## Layout and brand

- **Italic means drafted.** Text the skill wrote from Jira (status bullets, why text, theme evidence and questions, draft lines, likely-focus rows, outcome notes, milestone descriptions, ask talking points) is italic. Values read straight from Jira fields or the asks list (names, dates, statuses, health, flags) and text the leads wrote are regular. Every slide footer says so. Footnotes are regular.

- Authored on a 13.33 by 7.5 inch canvas and scaled by 0.75 onto the 10 by 5.625 inch Slides page, so every point size is 25% smaller. Font Roboto, the brand fallback for Adelle Sans; say so in the delivery note. Google Slides has it built in.
- Palette only: Warm Light `FCF4E8` background, paper `FFFFFF`, steel `333333`, blue `0074E8`, purple `8C4CBD`, zesty green `66CC66`, orange `FBAD17`, red `C0392B` for Critical, and dark green `1F7A3D` for Done or Closed. No greys, shadows, gradients, or centered titles. `test/slides_requests.test.js` fails on any other color.
- The flag mark top left is a steel right triangle, and the Workiva wordmark bottom right is steel text. The Slides API cannot place a local image, so the logo file is not used.
- Tables are real Slides tables with one row per item. Slides pads every cell by 0.1 in at the sides and 0.05 in above and below and the API cannot change it, so a row never gets shorter than its text plus that padding; shorten the text rather than expecting a row to fit.
- Health words: On Track (green), At Risk (orange), Critical (red). An unset or N/A health is a dash. The leads' boxes are dashed blue and stay in square brackets.

## Delivery note

Include: the Google Slides link; one line per slide; the file name with key and date; whether a previous deck was used and its date; the Roboto-for-Adelle-Sans swap; any unset health; stale status updates (older than 14 days); with an asks slide, each flag shown and the labelled tickets missing from the list; and that placeholders and draft lines are for the leads, not findings.
