# Moving a RAID log into Heads Up

Contents: [Before you start](#before-you-start) · [How RAID items map](#how-raid-items-map) · [Placing and batching](#placing-and-batching) · [What happens to the drafts](#what-happens-to-the-drafts) · [What to tell the user](#what-to-tell-the-user)

This applies to any existing risk list: a RAID log, a spreadsheet, a doc, meeting notes. This skill only prepares and explains. Drafting is done by `tpm-heads-up-write`, which shows a plan and waits for the user's explicit yes before it writes anything. Nothing reaches the ledger until a person accepts it in Heads Up. <!-- accept-gate -->

## Before you start

1. **The initiative is enrolled.** If not, give path B in [onboarding_paths.md](onboarding_paths.md) first. A capability ledger is needed only for items the source places on that capability (path C).
2. **The user can see the result.** Drafts show to the person they are drafted for and to the ledger's Jira assignee or its initiative's assignee. If the user is neither assignee, name who will see and accept them.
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

In a few lines: how many items and for which ledgers; what you are leaving out and why (assumptions, action items, closed items); then the five items in [Finishing](onboarding_paths.md#finishing). Link each ledger.
