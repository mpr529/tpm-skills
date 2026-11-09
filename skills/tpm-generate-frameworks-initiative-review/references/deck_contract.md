# Deck contract

The agent instructions are in [SKILL.md](../SKILL.md). This file is the slide, field and naming contract that `scripts/slides_requests.js` implements.

## Naming

| Thing                | Value                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| Review title         | `<KEY> Initiative Review <YYYY-MM-DD>`, the date the deck was generated                           |
| Drive file           | The same title, a Google Slides deck created in the Frameworks review folder                      |
| Slide footer         | `<KEY> Initiative Review · Generated <YYYY-MM-DD> · Bracketed lines are for the initiative leads` |
| Previous-deck lookup | Newest Drive file named `<KEY> Initiative Review <date>` dated before today                       |

Drive folder: `https://drive.google.com/drive/folders/15aDKj11gMozTh4PjZfJjfConwG-7dy7X` (id `15aDKj11gMozTh4PjZfJjfConwG-7dy7X`).

## Hierarchy

| Term | What it is                                                                                          |
| ---- | --------------------------------------------------------------------------------------------------- |
| L1   | The Initiative the user named.                                                                      |
| L2   | An Epic linked from the L1 by the `Contents` link ("is made up of"; the Epic is the `inwardIssue`). |
| L3   | Delivery epics under an L2. Never fetched and never given a slide.                                  |

## Jira fields

Resolve each field by name with `jira_get_fields`. Use the fallback id only when the name is missing or matches more than once, and say which fallback was used.

| Use                    | Name                                     | Fallback id         |
| ---------------------- | ---------------------------------------- | ------------------- |
| Status narrative       | `Status Update`, else `Narrative Update` | `customfield_24320` |
| Health                 | `Program Status`                         | `customfield_37121` |
| L2 engineering manager | `Engineering Manager`                    | `customfield_39720` |
| L2 product manager     | `Product Manager`                        | `customfield_39721` |
| L2 UX designer         | `UX Designer` (optional)                 | `customfield_26220` |
| L2 UX researcher       | `UX Researcher` (optional)               | `customfield_39722` |
| EAP date               | `EAP Date`                               | `customfield_39724` |
| GA date                | `GA Date`                                | `customfield_39725` |

Request these plus `summary`, `status`, `assignee`, `description`, `issuelinks`, `updated` on every issue. Description headings read by the extractor: `Blockers`, `Elevated Risks & Issues` (L2 and L1), and the leads headings `PMO Lead`, `Product Manager`, `Engineering Lead`, `UX Lead` (L1). The People column lists every known role in this order: PM, EM, Eng (engineering lead), UX, TPM. PM and EM come from the fields. UX comes from the optional UX fields, else the `UX Lead`, `UXD Lead` and `UX Designer` headings in the description. Eng comes from `Engineering Lead`. TPM comes from `PMO Lead`, else the Jira assignee, which is an assumption: the assignee on a TPMO epic is usually the PMO lead. Jira fields win over headings. A role with no value (blank, `TBD`, `N/A`, `None`, or only a `[~user]` mention) is left out. A Status Update's date is the bracketed date that starts it, such as `[10/28/26]` or `[11/02/2026]`. Treat `N/A`, `None`, `TBD`, `-` and a blank section as empty.

## Slide order

1. **Status in 60 seconds.** A pre-read: the kicker ends in "PRE-READ" and a purple tag reads "PRE-READ - before the review", so attendees read it ahead and the meeting spends under a minute here. Initiative name, health pill, leads line, three bullets (Slipped, Landing, Watch), L2 health counts, and a "Moved since" table (up to 3 rows; Slides pads table rows, so a fourth would run into the footer and wordmark).
2. **Capability health, needs attention.** Every Critical, then every At Risk capability, with a Status and why cell (status, reason tags, one or two sentences). Six rows per slide; more rows continue on another slide. With none, one line says so.
3. **Capability health, everything else.** In progress, then not started or on hold, then Done or Closed. Nine rows per slide; more rows continue on another slide. This slide uses the same column grid as slide 2: Capability, Health, Status and why, People, EAP, GA, Update.
4. **Risks that span capabilities** (1 to 5 themes): issues that only show up across the L2s, such as shared capacity, a dependency chain, a date pile-up, or green work that depends on at-risk work.
5. **In the leads' words.** Four fixed prompts with an answer box and up to four draft lines each: Biggest concerns right now, Questions we can’t answer yet, What we need from pillar leads, FYI, no action needed. Decisions needed from pillar leads are drafted under What we need from pillar leads.
6. **Last review's focus** (only when a previous deck exists). Type, focus from the previous review, outcome (Done, Partial, Not done, Dropped, [Confirm]), and what happened.
7. **Next 2 weeks.** "Where will your focus be in the next 2 weeks?" with a lead prompt and up to 5 rows (Slides pads table rows, so more would run into the footer) of Type, When, Likely focus, Who. A carried row ends with `[Carried over]` or `[Carried over Nx]`.
8. **Coming up.** One to three month columns of dated milestones with AT RISK and DEMO? tags.

## Reason tags

`CAPACITY` (engineering availability), `DATE SLIP` (committed date moved), `DEPENDENCY` (waiting on other work), `DECISION` (a decision or owner is not in place), `EXTERNAL` (customer or partner), `SCOPE` (requirements open). A capability takes one to three tags.

## Layout and brand

- **Italic means drafted.** Text the skill wrote from Jira (status bullets, why text, theme evidence and questions, draft lines, likely-focus rows, outcome notes, milestone descriptions) is italic. Values read straight from Jira fields (names, dates, statuses, health) and text the leads wrote are regular. Every slide footer says so. Footnotes are regular.

- Authored on a 13.33 by 7.5 inch canvas and scaled by 0.75 onto the 10 by 5.625 inch Slides page, so every point size is 25% smaller. Font Roboto, the brand fallback for Adelle Sans; say so in the delivery note. Google Slides has it built in.
- Palette only: Warm Light `FCF4E8` background, paper `FFFFFF`, steel `333333`, blue `0074E8`, purple `8C4CBD`, zesty green `66CC66`, orange `FBAD17`, red `C0392B` for Critical, and dark green `1F7A3D` for Done or Closed. No greys, shadows, gradients, or centered titles. `test/slides_requests.test.js` fails on any other color.
- The flag mark top left is a steel right triangle, and the Workiva wordmark bottom right is steel text. The Slides API cannot place a local image, so the logo file is not used.
- Tables are real Slides tables with one row per item. Slides pads every cell by 0.1 in at the sides and 0.05 in above and below and the API cannot change it, so a row never gets shorter than its text plus that padding; shorten the text rather than expecting a row to fit.
- Health words: On Track (green), At Risk (orange), Critical (red). An unset or N/A health is a dash. The leads' boxes are dashed blue and stay in square brackets.

## Delivery note

Include: the Google Slides link; one line per slide; the file name with key and date; whether a previous deck was used and its date; the Roboto-for-Adelle-Sans swap; any unset health; stale status updates (older than 14 days); and that placeholders and draft lines are for the leads, not findings.
