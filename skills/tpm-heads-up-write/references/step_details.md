# Step details

The steps are in [SKILL.md](../SKILL.md#instructions); this file holds the long form of steps 2 to 8. Names such as `draft_columns.md` and `after_writing.md` are files in this folder.

## Step 2: Check the inbox and map what you may write

Read `Drafts!A1:W1`: A to S must match the 19 headers in `draft_columns.md` exactly, in order, and T to W must be the four app columns. Then call `get_spreadsheet` on the inbox with the field mask `sheets.properties.title`, `sheets.protectedRanges.range`, `sheets.protectedRanges.description`, and check the `Drafts` sheet's protected ranges as in the Protected cells section of `draft_columns.md`. If the headers differ, or a protected range overlaps rows 2 and below of columns A to S, stop and say the inbox looks changed; ask the user to tell the owner of Heads Up. The response can list editors' email addresses; never repeat them. If the host's connector does not return protected ranges, treat the two documented ranges (row 1, and columns T to W) as the protected ranges and go on.

## Step 3: Find where each risk belongs

Read the Ledgers tab of the Heads Up spreadsheet (`ledger_key`, `ledger_type`, `name`, `assignee_name`, `l1_key`, `link_state`). Match the user's key or name against `ledger_key` and `name`; skip ledgers whose `link_state` is `Archived`. A risk about the whole initiative goes on the L1's own key; a risk for a capability goes on that capability's key. When the source does not say which ledger, default to the initiative's own key and tell the user a person can move it later with the ⋮ menu's **Move to…**. A capability for every item is not required. If there is no such ledger, or it is archived, stop and do not guess another ledger: say it has no ledger on Heads Up, and hand over to `tpm-heads-up-onboarding`, which reads the Jira cache to say why (initiative not enrolled, a capability that needs **Refresh L2 links**, Done in Jira, or archived) and what to do. **If the user names only a risk ID** (for example "update R-0042"), there is no ledger to find yet: read the Risks tab (step 4), find the row with that `risk_id`, and use its `tracker_key` as the ledger. If the ID is not there, the risk has `deleted_on` set, or its ledger is archived, say so and stop; Heads Up would refuse the draft.

## Step 4: Read what is already there, then decide new or change

Read the whole Risks tab by sheet name (`Risks`), not a fixed range, and compare the rows you got with the row count from `get_spreadsheet`; read in blocks of 1,000 rows if it is large, and say so if you could not read it all, since a missed risk means a duplicate draft. Find columns by header name; skip rows with `deleted_on` set; treat missing trailing cells as blank. For each thing in the source:

- Already a risk (same cause and effect, even if worded differently) and the source adds news: draft a **change** to that risk.
- Already a risk and the source adds nothing: do not draft it; tell the user it is already `R-0042`, with its link.
- New: draft a new risk.

Heads Up does not check for duplicates. You are the only duplicate check, so say which risks you matched.

## Step 5: Check the pending drafts, anyone's

Read `Drafts!A:W` once (you also use it to pick a unique `draft_id`). The inbox is shared company-wide, so look at every pending draft on the ledger, not only yours (pending means `resolved_on` is blank, because Heads Up sets it when a draft is accepted or rejected; `withdrawn` is not `TRUE`; and `proposed_at` is within 14 days). A draft's `target` is a ledger key for a new risk but a Risk ID for a change, so map each `R-` target to its ledger with the `tracker_key` from your Risks read. Do not draft something already pending. If it is someone else's, say so, naming them from `proposed_by` with the rule in [People](../SKILL.md#people), and leave it. If one of yours is pending and the source adds to it, include the fix to that row in the plan (step 7); do not change the row before the user says yes.

## Step 6: Build the rows

with `draft_columns.md` (columns, allowed values, blank-means-no-change) and `writing_risks.md` (how to write a risk, classify it, translate the source's ratings, and look up owners). Draft only what the source says, or a mapping or default the user confirmed; otherwise leave the field blank. Then:

- **Trace it.** When the source is a document, thread or notes with a link, put it in `links` as `display text | https://…`; `links` lives on the risk. Use `reason` (draft row only, at most 300 characters) for where the item came from and who said it. Note each item's source reference for the plan.
- **Flag sensitive items.** A risk about a named person (leaving, performance, availability) goes in the plan under **Check before drafting** with an explicit "keep this?" question. Draft it only after the user says yes to that item by name; a "go" for the whole plan does not cover it.
- **Flag a missing cause.** An item whose source gives no cause cannot be written as a risk statement, so it goes under the same heading, asking for the cause, or whether to draft it as written or leave it out.
- **Leave other gaps blank.** An item with no owner or date stays in the main table with that field blank; the plan says which fields are blank, in one line. Never invent the missing part.

## Step 7: Show the plan, wait for the yes, then write

(see Write gate in [SKILL.md](../SKILL.md#write-gate)). The plan covers new rows and any change to a pending row of yours. Then write all new rows in one `append_values` call to the bounded range `Drafts!A:S` on the inbox. Each row is exactly 19 text values, in header order. Never pad a row to the sheet's width, not even with empty strings: columns T to W are protected, and a value there makes the write fail for anyone but the app's owner. Before sending, check that every row has length 19. Apply any approved fix with `update_values`, one row at a time, to cells you located by header name in step 2; before each call, check its range is in row 2 or below, in a column whose header is one of the 19, and outside every protected range. Never start a cell with `=` or `+`: Sheets turns it into a formula, even in a text-formatted cell. Rephrase it (for example "Plus one engineer" instead of "+1 engineer"). Text starting `- `, `1. ` or a digit is safe.

- **If any append or update reports an error,** never retry it blindly: a retry needs fresh `draft_id` values, so a blind retry duplicates drafts. Read `Drafts!A:W` back, find your rows by `draft_id`, and report exactly which landed. If every row landed, report the write as a success, with a one-line note about the error. Follow the If a write reports an error section of `after_writing.md`.

## Step 8: Report and read back

(see Report in [SKILL.md](../SKILL.md#report)). On the user's next message in this conversation, read your rows back once by `draft_id`, without saying so, and mention a row only if its `feedback` lists a problem (see the Check the result section of `after_writing.md`). Fixing and withdrawing are in `after_writing.md`.

## Plan details

Full text of the new-drafts rule in the Write gate.

show a plan in plain language, laid out as in `chat_display.md` (Plan and report lines). Lead with a one-line recommendation and a clear "say go" to proceed; avoid internal jargon such as "batch one proposed". Then a short table (new or change, target, title, what changes, and where it came from; no draft ID), never the full 19 columns. Add the chat emojis from `chat_display.md` to the title and "what changes" cells; the inbox rows themselves stay plain text. When ratings were mapped from another scale, show the mapping table and the resulting priorities (see `writing_risks.md` (Translating other scales)). List risks about a named person and items missing a cause under their own heading (step 6). Show the full list with every rating only if the user asks. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. "Go" approves the main table, including items written with a blank owner or date. It does not approve anything under **Check before drafting**: each of those needs its own answer, and with a bare "go" they are left out and the report says so. Do not write on an assumed yes. If the user changes something, show the plan again. Keep questions short and answerable in plain text.

## Report details

Full text of the Report section in SKILL.md.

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
