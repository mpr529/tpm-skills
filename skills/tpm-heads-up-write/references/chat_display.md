# Chat display (not stored in Heads Up)

Use these emojis and labels **only in messages to the user** (write plans, reports, status on drafts). They mirror how Heads Up looks in the browser.

**Never** put them in inbox draft rows (columns A–S), titles, descriptions, or next steps. Write stored values only (`Timeline`, not `⏳`). See `draft_columns.md`.

The read skill, `tpm-heads-up-read`, uses the same labels.

Contents: [Labels](#labels) · [Flags](#flags) · [Plan and report lines](#plan-and-report-lines) · [Drafts in the report](#drafts-in-the-report) · [People](#people)

## Labels

Priority comes from Severity × Likelihood on a new draft, or from the ledger on a change. Show it, and Impact and Source, with these labels.

<!-- shared-block:heads-up-chat-labels -->

| Priority | In chat |
| --- | --- |
| High | 🔴 High |
| Medium | 🟠 Medium |
| Low | 🟡 Low |
| Unrated | Unrated (no emoji) |

| Impact (stored) | In chat (default) | Short on dense lists |
| --- | --- | --- |
| Timeline | ⏳ Timeline & Delivery | ⏳ Timeline |
| Customer | 💚 Customer Value | 💚 Value |
| Cost | 💸 Cost & Liability | 💸 Cost |

Always show a source's name with its emoji, since some emojis are not self-explanatory.

| Source (stored) | In chat |
| --- | --- |
| Technical | 🔧 Technical |
| People & Capacity | 👥 People & Capacity |
| Dependency | 🔗 Dependency |
| Security & Compliance | 🔒 Security & Compliance |
| Decisions & Alignment | ❔ Decisions & Alignment |
| Customer & Market | 📈 Customer & Market |

<!-- /shared-block:heads-up-chat-labels -->

## Flags

When proposing or summarizing flags in chat:

- **🔥 Materialized** when `materialized` is `TRUE` in the plan
- **✋ Raised** when proposing `raised_to_l1` `TRUE`

In the sheet, write the stored values from `draft_columns.md#allowed-values`: `TRUE` to turn a flag on, `FALSE` to turn it off, blank for no change.

## Plan and report lines

**Write gate plan** (before append), in this order:

1. One line with a recommendation and how to proceed, in plain words: "I'd write these 6 new risks to TPMO-9002. Say go and I'll write them, or tell me what to change." No internal jargon ("batch one proposed", "draft rows").
2. A short table with new or change, target, title, what changes, and where it came from. No draft ID (it means nothing to the reader) and never the draft columns or full rows. The emojis go inside those cells.
3. When ratings were translated from another scale, the mapping table from `writing_risks.md` (Translating other scales).
4. Under **Check before drafting**, any risk about a named person, with "keep this?", and any item missing a cause, asking for it. Say that a "go" covers the table only, and these need their own answer. Items missing only an owner or date stay in the table; say in one line which fields will be blank ("4 have no owner; left blank for the ledger's team to fill").
5. That drafts expire after 14 days and that nothing reaches the ledger until a person accepts them. <!-- accept-gate -->

| Kind | Target | Title | What | From |
| --- | --- | --- | --- | --- |
| New | TPMO-9002 | Custom roles may not survive the migration | ⏳ Timeline & Delivery · 🟠 Medium | Wed sync notes |
| Change | R-0101 | Platform API may slip the March release | Next step updated · ✋ Raised | Platform thread, Nov 12 |

Show the full list with every rating only if the user asks.

## Drafts in the report

After writing, show each draft like the read skill shows a risk: a first line, then bullets, the first one unlabeled. Group them under the ledger ("On TPMO-9002"). No table, no draft ID.

A **new risk** has no risk ID yet, so no link. Show what went into the priority, because Accept saves at once with no form and this is the reader's only look at the rating. If severity and likelihood are blank, the line says "Not rated".

New · Okta group cleanup may slip

- 🟠 Medium (Major × Possible) · ⏳ Timeline · 🔗 Dependency
- Owner: Chris Kempf
- Description: Because TSO has limited capacity, the group cleanup may slip past quarter end.
- Next step: Confirm TSO availability by Nov 15.

A **change** links the existing risk ID and lists only what changes (a rating change shows `Major × Possible → 🟠 Medium`):

[R-0036](https://example.com/exec?risk=R-0036) · SAASOPs Dependency for Okta Group Creation · Change

- Changes: Next step updated to "Chris to confirm TSO capacity"; ✋ Raise to L1 off → on.

End the report with the five next-action items from the Report section of [SKILL.md](../SKILL.md#report) and the one line "Open the link and give it a minute; you should see N drafts. If any are missing, tell me and I'll check them for errors." Do not mention `feedback` after a successful write.

Do not list full row text unless asked.

## People

Never show an email address in chat. Show a ledger's assignee by `assignee_name` from Ledgers. `scripts/ledger_context.ts` already shows people this way. The same rule is in `tpm-heads-up-read`.

<!-- shared-block:heads-up-names-from-email -->

Show a person known only by an email (in `owners` or `proposed_by`) as the part before the `@`, split on `.` or `_` only, each word capitalized, a hyphen kept inside a word, and trailing digits dropped: `jordan.avery@example.com` becomes "Jordan Avery", `kaylen.williams-henry@example.com` becomes "Kaylen Williams-Henry", and `jdoe2@example.com` becomes "Jdoe". Do it silently, never show the email, and do not look the name up in any other spreadsheet just to display it.

<!-- /shared-block:heads-up-names-from-email -->
