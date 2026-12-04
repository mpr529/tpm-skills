# Moving a RAID log into Heads Up

Contents: [Before you start](#before-you-start) · [How RAID items map](#how-raid-items-map) · [Elevated risks in Jira](#elevated-risks-in-jira) · [Placing and batching](#placing-and-batching) · [What happens to the drafts](#what-happens-to-the-drafts) · [What to tell the user](#what-to-tell-the-user)

This applies to any existing risk list: a RAID log, a spreadsheet, a doc, meeting notes. This skill only prepares and explains. Drafting is done by `tpm-heads-up-write`, which shows a plan and waits for the user's explicit yes before it writes anything. Nothing reaches the ledger until a person accepts it in Heads Up. <!-- accept-gate -->

## Before you start

1. **The initiative is enrolled.** If not, give path B in `onboarding_paths.md` first. A capability ledger is needed only for items the source places on that capability (path C).
2. **The user can see the result.** Drafts show to the person they are drafted for and to the ledger's Jira assignee or its initiative's assignee. The user can accept their own drafts one at a time. If they are neither assignee, name the assignee, who also sees the drafts and is the only one with Bulk accept.
3. **The source is readable.** A Google Doc, a sheet, a pasted table or a file. If the agent cannot read it, ask the user to paste it.
4. **Check what is already there.** `tpm-heads-up-write` reads each ledger and matches risks that are already on it, so a repeat import does not duplicate them.

## How RAID items map

Heads Up has one kind of item: a risk. There is no Type field.

| In the source | In Heads Up |
| --- | --- |
| Risk | A risk. The description starts "Because of [cause], [event] may occur, which would [effect]." |
| Issue (already happening) | A risk with **Materialized** set. Propose it only when the source says it has happened |
| Dependency | A risk with Source **Dependency** (the 🔗 Dependency quick filter shows them) |
| Decision needed | A risk with Source **Decisions & Alignment** (the ❔ Decision quick filter shows them) |
| Assumption | No home yet. Leave it out, or mention it as the cause in a related risk's description |
| Action item | Not a risk. Leave it in Jira, Monday or the user's list; a related risk's next step can mention it |
| Closed or past items | Leave them out unless the user wants the history; a closed risk needs a close reason and an outcome |
| Owner | The Owners field (a name or email). Names are matched against the company directory; unmatched names stay as plain text |
| Mitigation or action | The Next step |
| Priority or score | Severity and Likelihood. Do not assume a structure: the source may use High/Medium/Low, P1 to P3, a number, colors, free text or nothing. `tpm-heads-up-write` proposes a mapping onto severity and likelihood and shows it, with the resulting priority, for the user to confirm. Priority itself is calculated and cannot be set directly |

Each item that is not already a risk statement needs one written from the source. Do not invent causes, dates or owners.

## Elevated risks in Jira

Many TPMO tickets already list risks in an **Elevated Risks & Issues** section of the description, mostly capability (L2) tickets; the L1 template has no such heading. Those are a ready-made source for a first import. `scripts/elevated_risks.ts` applies the rules below to the saved tickets (how to run it: `script_steps.md`).

**Which tickets.** The initiative's own ticket, and each capability whose `l1_keys` in `Jira cache`, split on commas, include the initiative key exactly. Leave out capabilities Done in Jira. Read them with `jira_batch_get_issues`, asking only for `summary` and `description`, a few dozen keys per call.

**Finding the section.** A heading line (`h1.` to `h6.`) whose text starts with "Elevated Risks", usually `h2. Elevated Risks & Issues`, or a `{panel:title=Elevated Risks…}` block. The section runs from the line after the heading to the next heading line, `{panel` or the end of the description. No such heading means no elevated risks on that ticket. When the connector returns Markdown, a Markdown heading (`## Elevated Risks & Issues`) starts the section the same way, and the next Markdown heading ends it.

**What counts as an item.** Each bullet is one item: a line that starts, after optional spaces, with `*`, `-` or `#` (repeated for depth, such as `**`) and then a space, as in ` * Vendor support load…`. A wrapped line that does not start that way belongs to the bullet above it. With no bullets at all, each non-blank line is one item. A line starting `*bold*` is text, not a bullet. Keep the item's words; drop Jira markup such as `*bold*` and `{color}` tags, and show a `[~username]` mention as a name (`[~jordan.avery]` becomes Jordan Avery), never an email. Leave out:

- **Empty markers.** A section that is blank or holds only `-`, `None`, `N/A`, `NA`, `TBD`, `None at this time` or `None recorded` has no risks.
- **Lines Heads Up sent.** A line whose link goes to `APP_URL?risk=` (`APP_URL` from `heads_up_config.md`) was written by **Jira Sync ▾ → Send risks** and is already a risk in Heads Up. Do not import it; name its Risk ID if the link shows one. A `?risk=` link to any other site is an ordinary item.
- **Unreadable description.** When Jira returns a description that is not text (an Atlassian Document Format object), the ticket cannot be checked. Say so for that ticket; never report it as having no elevated risks.
- **Link only.** An item that is only a link to a risk register kept elsewhere is not a risk. Offer to read that register as a RAID log instead.
- **Not a risk.** Pasted overview text or status notes. Leave them out and say so.

**Where each item goes.** Items from a capability's ticket go on that capability's ledger; items from the initiative's ticket go on the initiative's ledger. When a capability has no ledger yet, keep its items apart and let the user choose: get the ledger first (path C), or put them on the initiative's ledger now and move them with the ⋮ menu's **Move to…** once the capability's ledger exists. Hand the items to `tpm-heads-up-write` with, for each one, the ticket key and a link to the ticket, built from the `self` URL of the issue you fetched (`https://<host>/rest/api/2/issue/123` gives `https://<host>/browse/<KEY>`); with no `self` URL, from the `JIRA_BASE_URL` environment variable if it is set; otherwise give the key alone. Never ask for a URL. These items rarely carry severity, likelihood or an owner, so expect `tpm-heads-up-write` to offer its unrated defaults. A label such as "(Rising Concern)" stays in the text as a hint for severity, never as a rating on its own.

**What it does not change.** Reading does not touch the tickets. Once the risks are in Heads Up, the ticket's assignee can choose **Jira Sync ▾ → Send risks**, which replaces that whole section with Heads Up's lines, so the ticket and the ledger say the same thing. Anything left out of the import is dropped from the ticket then, so say which items you are leaving out and why.

## Placing and batching

- **Ledger placement.** Items the source places on a capability go on that capability's ledger. When the source does not say, default to the initiative's own ledger and tell the user a risk can be moved later (the ⋮ menu's **Move to…**). Do not make the user assign every item to a capability first.
- **Batching.** Offer batches by ledger only when there are several target ledgers, starting with the open and highest-priority items. For one ledger, offer to write all of them now.
- Tell the user the count before handing it to `tpm-heads-up-write`, with a recommendation and a plain "say go" to proceed.

## What happens to the drafts

- They appear in the ledger's risk table, marked as drafts, each with **Accept** and **Reject**. A tab with drafts shows a small count.
- **Accept** saves the draft at once, with no form. The risk is created or changed in the accepting person's name, with the same rules as one typed by hand. To adjust it, edit the risk afterwards.
- A ledger with 3 or more drafts also shows **Bulk accept** to the ledger's or initiative's assignee (nobody else, not even the drafter). They tick the drafts to accept, new risks and changes together, and accept them in one step; any that fail say why and stay as drafts. It is never required; Accept each draft instead if they prefer.
- A draft that is not accepted or rejected within **14 days** expires. A draft with a problem (for example a value the app does not recognise) is not shown to anyone until it is fixed; `tpm-heads-up-write` can check and fix these when the user reports a missing draft.

## What to tell the user

In a few lines: how many items and for which ledgers; what you are leaving out and why (assumptions, action items, closed items); then the five items in the Finishing section of `onboarding_paths.md`. Link each ledger.
