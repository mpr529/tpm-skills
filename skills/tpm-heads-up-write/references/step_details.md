# Step details

The steps are in [SKILL.md](../SKILL.md#instructions); this file holds the long form of steps 2 to 8, the plan and the report. `$WORK` is a new folder for this run and `<skill-dir>` is this skill's folder. Names such as `draft_columns.md` and `after_writing.md` are files in this folder.

## Step 2: Check the inbox and map what you may write

Read `Drafts!A1:W1`: A to S must match the 19 headers in `draft_columns.md` exactly, in order, and T to W must be the four app columns. Then call `get_spreadsheet` on the inbox with the field mask `sheets.properties.title`, `sheets.protectedRanges.range`, `sheets.protectedRanges.description`, and check the `Drafts` sheet's protected ranges as in the Protected cells section of `draft_columns.md`. If the headers differ, or a protected range overlaps rows 2 and below of columns A to S, stop and say the inbox looks changed; ask the user to tell the owner of Heads Up. The response can list editors' email addresses; never repeat them. If the host's connector does not return protected ranges, treat the two documented ranges (row 1, and columns T to W) as the protected ranges and go on.

## Step 3: Find where each risk belongs

Read the Ledgers tab of the Heads Up spreadsheet (`ledger_key`, `ledger_type`, `name`, `assignee_name`, `l1_key`, `link_state`). Match the user's key or name against `ledger_key` and `name`; skip ledgers whose `link_state` is `Archived`. A risk about the whole initiative goes on the L1's own key; a risk for a capability goes on that capability's key. When the source does not say which ledger, default to the initiative's own key and tell the user a person can move it later with the ⋮ menu's **Move to…**. A capability for every item is not required. If there is no such ledger, or it is archived, stop and do not guess another ledger: say it has no ledger on Heads Up, and hand over to `tpm-heads-up-onboarding`, which reads the Jira cache to say why (initiative not enrolled, a capability that needs **Refresh L2 links**, Done in Jira, or archived) and what to do. **If the user names only a risk ID** (for example "update R-0042"), there is no ledger to find yet: pass it to `ledger_context.ts` as `--risk R-0042` (step 4), which finds the row with that `risk_id` and uses its `tracker_key` as the ledger. If the ID is not there, the risk has `deleted_on` set, or its ledger is archived, say so and stop; Heads Up would refuse the draft.

## Step 4: Read what is already there, then decide new or change

Follow `ledger_context.md`: a read-only sub-agent saves the whole Risks tab (by sheet name, `Risks`, not a fixed range, in blocks of 1,000 rows if it is large) and `Drafts!A:W` to files, and `scripts/ledger_context.ts` prints the live risks on the target ledgers (rows with `deleted_on` set are skipped; columns are found by header name; missing trailing cells read as blank). If the reader could not read the whole Risks tab, say so in the plan, since a missed risk means a duplicate draft. For each thing in the source:

- Already a risk (same cause and effect, even if worded differently) and the source adds news: draft a **change** to that risk.
- Already a risk and the source adds nothing: do not draft it; tell the user it is already `R-0042`, with its link.
- New: draft a new risk.

Heads Up does not check for duplicates. You are the only duplicate check, so say which risks you matched.

## Step 5: Check the pending drafts, anyone's

The same script output lists the pending drafts on the target ledgers. The inbox is shared company-wide, so it covers every pending draft on the ledger, not only yours (pending means `resolved_on` is blank, because Heads Up sets it when a draft is accepted or rejected; `withdrawn` is not `TRUE`; and `proposed_at` is within 14 days). A draft's `target` is a ledger key for a new risk but a Risk ID for a change, so the script maps each `R-` target to its ledger with the `tracker_key` from the Risks tab. Do not draft something already pending. If it is someone else's, say so, naming them as the script does (the People rule in `chat_display.md`), and leave it. If one of yours (`yours`) is pending and the source adds to it, include the fix to that row in the plan (step 7); do not change the row before the user says yes. The saved `drafts.json` is also what `validate_rows.ts` checks a new `draft_id` against.

## Step 6: Build the rows

with `draft_columns.md` (columns, allowed values, blank-means-no-change) and `writing_risks.md` (how to write a risk, classify it, translate the source's ratings, and look up owners). Draft only what the source says, or a mapping or default the user confirmed; otherwise leave the field blank. Then:

- **Trace it.** When the source is a document, thread or notes with a link, put it in `links` as `display text | https://…`; `links` lives on the risk. Use `reason` (draft row only, at most 300 characters) for where the item came from and who said it. Note each item's source reference for the plan.
- **Flag sensitive items.** A risk about a named person (leaving, performance, availability) goes in the plan under **Check before drafting** with an explicit "keep this?" question. Draft it only after the user says yes to that item by name; a "go" for the whole plan does not cover it.
- **Flag a missing cause.** An item whose source gives no cause cannot be written as a risk statement, so it goes under the same heading, asking for the cause, or whether to draft it as written or leave it out.
- **Leave other gaps blank.** An item with no owner or date stays in the main table with that field blank; the plan says which fields are blank, in one line. Never invent the missing part.
- **Check against the source.** Before the plan is shown, run the fresh-context check in `source_check.md`: list each drafted field with the source passage it came from, a sub-agent flags owners, dates or ratings the source does not state, and you fix them and re-check once.

Write the planned rows to `$WORK/planned.json`: the exact `values` you will append, one list of 19 strings per row.

## Step 7: Show the plan, wait for the yes, then write

(see Write gate in [SKILL.md](../SKILL.md#write-gate)). **Before the plan is shown,** run `node <skill-dir>/scripts/validate_rows.ts --rows "$WORK/planned.json" --drafts "$WORK/drafts.json"`. It checks what used to be checked by eye: every row is exactly 19 text values, choice columns hold only allowed values (its own copy of `draft_columns.md`), no cell starts with `=`, `+`, `@` or a `-` with no space after it, each `draft_id` is well formed and unique in the batch and on the inbox, `reason` is at most 300 characters, and the other column rules. Fix every line it prints and run it again until it prints `OK`. Exit 2 means the file is not a list of rows.

The plan covers new rows and any change to a pending row of yours. **After the yes, run `validate_rows.ts` again** on the file you are about to send (the user may have changed something), then write all new rows in one `append_values` call to the bounded range `Drafts!A:S` on the inbox, with that file's rows as `values`, unchanged. Each row is exactly 19 text values, in header order. Never pad a row to the sheet's width, not even with empty strings: columns T to W are protected, and a value there makes the write fail for anyone but the app's owner. Apply any approved fix with `update_values`, one row at a time, to cells you located by header name in step 2; validate the whole fixed row first with `--fixes` (its `draft_id` must already be on the inbox), and before each call check its range is in row 2 or below, in a column whose header is one of the 19, and outside every protected range. Never start a cell with `=`, `+` or `@`, or with a `-` that has no space after it: Sheets turns it into a formula, even in a text-formatted cell. Rephrase it (for example "Plus one engineer" instead of "+1 engineer"). Text starting `- `, `1. ` or a digit is safe. Every `append_values` and `update_values` call is made by you, the main agent, after the user's yes; sub-agents only read.

- **If any append or update reports an error,** never retry it blindly: a retry needs fresh `draft_id` values, so a blind retry duplicates drafts. Read `Drafts!A:W` back, find your rows by `draft_id`, and report exactly which landed. If every row landed, report the write as a success, with a one-line note about the error. Follow the If a write reports an error section of `after_writing.md`.
- **Without a shell** (Claude chat), check the same rules by eye before the plan and again before the write: every row length 19, allowed values only, no leading `=`, `+` or `@`, no `-` without a space after it, unique `draft_id`, `reason` at most 300 characters.

## Step 8: Report and read back

(see Report in [SKILL.md](../SKILL.md#report)). On the user's next message in this conversation, read your rows back once by `draft_id`, without saying so, and mention a row only if its `feedback` lists a problem (see the Check the result section of `after_writing.md`). Fixing and withdrawing are in `after_writing.md`.

## Plan details

The long form of the new-drafts rule in the Write gate.

show a plan in plain language, laid out as in `chat_display.md` (Plan and report lines). Lead with a one-line recommendation and a clear "say go" to proceed; avoid internal jargon such as "batch one proposed". Then a short table (new or change, target, title, what changes, and where it came from; no draft ID), never the full 19 columns. Add the chat emojis from `chat_display.md` to the title and "what changes" cells; the inbox rows themselves stay plain text. When ratings were mapped from another scale, show the mapping table and the resulting priorities (see `writing_risks.md` (Translating other scales)). List risks about a named person and items missing a cause under their own heading (step 6). Show the full list with every rating only if the user asks. Show the plan only after `validate_rows.ts` prints `OK` and the source check (step 6) is done. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. "Go" approves the main table, including items written with a blank owner or date. It does not approve anything under **Check before drafting**: each of those needs its own answer, and with a bare "go" they are left out and the report says so. Do not write on an assumed yes. If the user changes something, show the plan again. Keep questions short and answerable in plain text.

## Report details

The long form of the Report section in SKILL.md.

Tell the user, in a few lines. Use `chat_display.md` here only; never in sheet cells.

- What you drafted, grouped under the ledger ("On TPMO-9002"), no table and **no draft ID** (it means nothing to the reader), in the format at `chat_display.md` (Drafts in the report): a **new risk** has no link (no risk ID yet), a **change** links its `R-0042` app page and lists only what changes. Show what went into a priority, as `🟠 Medium (Major × Possible)`, because Accept saves at once with no form.
- What you did not draft and why: already a risk (link it), not a risk, could not find the ledger.
- Anything you left blank or guessed: an owner you could not match, an Impact or Source that could go either way (say which and why).
- That nothing is in the ledger until someone accepts it. <!-- accept-gate -->
- **Next action**, all five:
  - a direct link to each ledger you drafted to (`?l2=` for a capability, `?l1=` for an initiative; see `heads_up_config.md` (Links)), because opening it is what loads the drafts; Heads Up is a standalone app today, not part of the initiative dashboard;
  - how drafts are accepted: **Accept** per draft, or **Bulk accept** for the ledger's or initiative's assignee when 3 or more are waiting;
  - that drafts expire after 14 days;
  - that the user can accept their own drafts one at a time, and, when they are not the assignee, who else sees them and has Bulk accept (name from `assignee_name`);
  - one suggestion: retire or redirect wherever the user tracked these risks before, so there is one source of truth.
- One short line with the count: "Open the link and give it a minute; you should see N drafts. If any are missing, tell me and I'll check them for errors."

Do not mention the `feedback` column after a successful write. Do not list the rows' full text unless asked.

## Troubleshooting

The full list behind the Troubleshooting section of SKILL.md.

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP.
- **`INBOX_SPREADSHEET_ID` is a placeholder (`PASTE_…`):** stop and tell the user the inbox is not set up yet: whoever runs Heads Up has to create it and share the ID.
- **The request says "risk" or "RAID log" but never names Heads Up, an initiative key or a ledger:** ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.
- **`Drafts!A1:S1` does not match `draft_columns.md`:** stop and say the inbox looks changed; ask the user to tell the owner of Heads Up.
- **No ledger exists for the key, or it is archived:** do not guess another ledger; hand over to `tpm-heads-up-onboarding` (step 3).
- **A script exits 2:** a saved tab is not a `get_values` result or a column is missing; re-read that tab once, then stop and report the error.
- **A draft shows a problem in its `feedback`:** see `after_writing.md`.
- **A draft fails validation or the write errors:** show the failing field and error, fix and re-validate, and write nothing until the whole draft validates.
