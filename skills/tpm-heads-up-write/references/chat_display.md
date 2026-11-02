# Chat display (not stored in Heads Up)

Use these emojis and labels **only in messages to the user** (write plans, reports, status on drafts). They mirror how Heads Up looks in the browser.

**Never** put them in inbox draft rows (columns A–S), titles, descriptions, or next steps. Write stored values only (`Timeline`, not `⏱️`). See [draft_columns.md](draft_columns.md).

The read skill uses the same chat labels: [tpm-heads-up-read/references/chat_display.md](../../tpm-heads-up-read/references/chat_display.md).

Contents: [Priority](#priority) · [Flags](#flags) · [Impact](#impact) · [Plan and report lines](#plan-and-report-lines)

## Priority

When you show computed Priority in chat (from Severity × Likelihood on a new draft, or from the ledger on a change):

| Priority | In chat            |
| -------- | ------------------ |
| High     | 🔴 High            |
| Medium   | 🟠 Medium          |
| Low      | 🟡 Low             |
| Unrated  | Unrated (no emoji) |

## Flags

When proposing or summarizing flags in chat:

- **🔥 Materialized** when `materialized` is `TRUE` in the plan
- **✋ Raised** when proposing `raised_to_l1` `TRUE`

In the sheet, write the stored values from [draft_columns.md](draft_columns.md#allowed-values): `TRUE` to turn a flag on, `FALSE` to turn it off, blank for no change.

## Impact

| Stored   | In chat (plans and reports) |
| -------- | --------------------------- |
| Timeline | ⏱️ Timeline & Delivery      |
| Customer | 💚 Customer Value           |
| Cost     | 💸 Cost & Liability         |

## Plan and report lines

**Write gate plan** (before append): a short table with new or change, target, title, and what changes. No draft ID (it means nothing to the reader) and never the draft columns or full rows. The emojis go inside those cells:

| Kind   | Target    | Title                                      | What                               |
| ------ | --------- | ------------------------------------------ | ---------------------------------- |
| New    | TPMO-9002 | Custom roles may not survive the migration | ⏱️ Timeline & Delivery · 🟠 Medium |
| Change | R-0101    | Platform API may slip the March release    | Next step updated · ✋ Raised      |

## Drafts in the report

After writing, show each draft like the read skill shows a risk: a first line, then bullets, the first one unlabeled. Group them under the ledger ("On TPMO-9002"). No table, no draft ID.

Source (always with its name): ⚙️ Technical · 🧑‍💻 People & Capacity · 🔗 Dependency · 🛡️ Security & Compliance · ❔ Decisions & Alignment · 📈 Customer & Market.

A **new risk** has no risk ID yet, so no link. Show what went into the priority, because Accept saves at once with no form and this is the reader's only look at the rating. If severity and likelihood are blank, the line says "Not rated".

New · Okta group cleanup may slip

- 🟠 Medium (Major × Possible) · ⏱️ Timeline · 🔗 Dependency
- Owner: Chris Kempf
- Description: Because TSO has limited capacity, the group cleanup may slip past quarter end.
- Next step: Confirm TSO availability by Nov 15.

A **change** links the existing risk ID and lists only what changes (a rating change shows `Major × Possible → 🟠 Medium`):

[R-0036](https://example.com/exec?risk=R-0036) · SAASOPs Dependency for Okta Group Creation · Change

- Changes: Next step updated to "Chris to confirm TSO capacity"; ✋ Raise to L1 off → on.

Do not list full row text unless asked.
