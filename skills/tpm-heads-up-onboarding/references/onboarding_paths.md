# Onboarding paths

Contents: [How Heads Up is meant to be used](#how-heads-up-is-meant-to-be-used) · [Words people use](#words-people-use) · [Priority and the update flag](#priority-and-the-update-flag) · [Views](#views) · [Reading the state](#reading-the-state) · [Path A: where it stands](#path-a-where-it-stands) · [Path B: enroll an initiative](#path-b-enroll-an-initiative) · [Path C: a new capability ledger](#path-c-a-new-capability-ledger) · [Path E: who can do what](#path-e-who-can-do-what) · [Path F: all my initiatives](#path-f-all-my-initiatives) · [Path G: contributing to someone else's ledger](#path-g-contributing-to-someone-elses-ledger) · [Ledger notices](#ledger-notices) · [Finishing](#finishing) · [Step details](#step-details)

Heads Up has two levels. An **initiative** (L1, a TPMO initiative in Jira) has its own ledger for risks about the whole initiative, and it shows the capability risks raised to it. Every **capability** (L2, an epic linked to the initiative in Jira) has exactly one ledger. Heads Up follows Jira: it never changes Jira on its own, and it never deletes a ledger or a risk because of a change in Jira.

## How Heads Up is meant to be used

Heads Up connects the capability teams (L2) to the initiative above them (L1) without a meeting or a status chase.

- **L2 owners** keep their capability's risks current in its ledger, and can ask others (an engineering manager, a product manager, an engineer) to log risks there too; contributors need no ownership. When a risk is high enough that the L1 lead should know, they choose **Raise to L1**. It is an easy way to keep the L1 lead up to speed, not a request for action. Raising does not notify anyone. It makes the risk visible on the L1 ledger view. There is no formal review process for raised risks yet.
- **L1 owners** see their initiative's own risks and every capability risk raised to them in one place, instead of tracking each L2 separately.
- **Issues are materialized risks.** There is no separate issue type. When a risk is happening, mark it **Materialized**. That locks its likelihood at Almost certain.
- **Decisions and dependencies** are risks whose **Source** is Decisions & Alignment or Dependency. Use the **🔗 Dependency** and **❔ Decision** quick filters above the risk table to get a dependency view or a decision log.
- **Jira is for escalation.** Risks stay in Heads Up until a person chooses **Jira Sync ▾ → Send risks**. A Jira ticket gets a lot of attention, and Heads Up lets teams track more than what warrants that.
- **It is not a task list.** Action items stay in Jira, Monday or a personal list. The closest thing in Heads Up is a risk's next step.
- **Keep it current.** Each risk shows an update flag once Last updated is older than a threshold set by its priority (see [Priority and the update flag](#priority-and-the-update-flag)). Unrated risks flag after 7 days, so rate them.

Heads Up is a **standalone app** today, opened from its own link, not part of the initiative dashboard.

## Words people use

| People say | In the app |
| --- | --- |
| "enabled" | **enrolled** |
| "sync to Jira", "raise to Jira", "push to Jira" | **Jira Sync ▾ → Send risks**, done by a person in the app; this skill does not touch Jira |
| "escalate to the L1", "flag for the initiative lead" | **Raise to L1**, a different action from sending to Jira: it shows the risk on the L1 view and writes nothing to Jira |
| "an issue" | a risk marked **Materialized** |

## Priority and the update flag

Priority is calculated from **Severity** and **Likelihood**; it cannot be typed or edited directly. Change the severity or likelihood to change it. For example, Major × Possible gives Medium. A risk missing either rating is **Unrated**. Materialized locks likelihood at Almost certain.

The update flag shows once Last updated is more than **7 days** old for a High risk, **14 days** for Medium, **30 days** for Low, and **7 days** for Unrated, so unrated risks get rated. Closed risks never flag.

When a RAID log uses another scale (High/Medium/Low, P1 to P3, a score, colors), `tpm-heads-up-write` proposes how it maps onto severity and likelihood and shows the result for the user to confirm before it writes anything.

## Views

- **View ▾ → Show closed**: closed risks are hidden by default.
- **View ▾ → Show deleted**: deleted risks, with Restore for those who can delete (path E).
- **🔗 Dependency** and **❔ Decision** quick filters above the risk table: only risks with that Source.
- **⋮ row menu**: hover a risk and open the ⋮ menu at the right end of its row for **Move to…** and **Delete**.

## Reading the state

Read by header name. Tabs and columns used:

| Tab | Columns | Tells you |
| --- | --- | --- |
| `Ledgers` | `ledger_key`, `ledger_type` (L1 or L2), `name`, `assignee_name`, `l1_key`, `link_state`, `jira_status` | which keys are enrolled, who is assigned, whether a ledger is Archived |
| `Jira cache` | `key`, `type` (Initiative or Capability), `name`, `status_category`, `assignee_name`, `l1_keys` | initiatives and capabilities in Jira, enrolled or not |

Keys starting `DEMO-` are made-up initiatives used for demos; do not onboard real users onto them.

Check these in order; the first that matches is the state. `scripts/ledger_state.ts` checks them the same way from the saved tabs (how to run it: `script_steps.md`).

| State | How you see it |
| --- | --- |
| `Ledgers` row with `link_state` Archived | **Archived**: its tab is gone and its risks no longer count |
| `Ledgers` row with `jira_status` Done | **Enrolled, Done in Jira**: it keeps its ledger and risks, with a Done in Jira notice |
| Initiative or capability in `Ledgers` | **Enrolled** |
| Capability in `Jira cache` with `status_category` Done, no `Ledgers` row | **Done in Jira**: it does not get a ledger, and Refresh L2 links will not add one |
| Capability in `Jira cache` with an enrolled `l1_keys` initiative, no `Ledgers` row | **Missing ledger**: see path C |
| In `Jira cache`, not in `Ledgers` | **Not enrolled** (an initiative), or a capability whose initiative is not enrolled (path B) |
| In neither tab | **Not found**. Check the key, or that it is a TPMO initiative or a capability linked to one |

## Path A: where it stands

Say the state in one line, then the next action: not enrolled (path B), missing ledger (path C), Done in Jira with no ledger (it gets no ledger, so there is nothing to set up), enrolled (point to the initiative's link and, if they came to bring risks in, path D). If the key's assignee is blank in Jira, say it cannot be enrolled until someone is assigned in Jira.

## Path B: enroll an initiative

**Who can:** the Jira assignee of the initiative, or of any capability Jira links to it, including a Done capability. Everyone else sees the name of the initiative's assignee on the home page ("Ask <name> to enroll"). An initiative with **no assignee** cannot be enrolled by anyone, capability assignees included, until someone is assigned in Jira.

**How, in the app:**

1. Open Heads Up and find the initiative under **Not enrolled yet** on the home page (or search for it or one of its capabilities).
2. Choose **Enroll**. A preview lists the initiative's own ledger and every capability Jira links to it, each marked **Added** (gets a ledger), **Skipped: Done in Jira** (no ledger) or **Also linked to another initiative**.
3. Check the preview, then choose **Enroll**. Heads Up creates the ledgers and opens the initiative. The new ledgers start empty.

Things to tell the user about the preview:

- A capability **also linked to another initiative** that is not enrolled is added here, and the other initiative will not see its risks.
- A capability whose ledger is already on **another enrolled initiative** stays there and is not added.
- A capability missing from the preview is fixed by linking it in Jira, then choosing **Refresh L2 links** (path C).
- There is no way to enroll a capability on its own; its initiative is enrolled.

## Path C: a new capability ledger

Capability ledgers come from Jira links, not from a button. For a capability on an **enrolled** initiative:

1. In Jira, link the capability (the epic) to the initiative, if it is not already.
2. In Heads Up, open the initiative and choose **Jira Sync ▾ → ↻ Refresh L2 links** at the top right. It also runs by itself each night. It only updates the list of capabilities; it never changes risks or writes to Jira.
3. The capability gets its own tab. Find it by the capability's name, or open its link.

If the capability does not appear: it may be Done in Jira (no ledger), already on another enrolled initiative (it stays there), or not yet linked in Jira. A capability whose initiative is not enrolled opens the enroll prompt instead, which says which initiative to enroll (path B).

The capability's Jira assignee owns the ledger for drafts (see path E). If the capability has no assignee in Jira, its initiative's assignee still can.

## Path E: who can do what

- **Create and edit risks:** anyone signed in with a company account can create and edit any risk in an enrolled ledger.
- **Accept or reject a draft:** the person who drafted it, and the Jira assignee of its capability or of its initiative. Nobody else sees the draft.
- **Move a risk to another ledger:** anyone who can edit it. Hover the risk, open the ⋮ menu at the right end of its row, and choose **Move to…**. It lists the initiative's own ledger and its capabilities' ledgers.
- **Delete, restore or permanently delete a risk:** the person who logged it, and the assignee of its capability or its initiative. Hover the risk and choose **Delete** in the ⋮ menu at the right end of its row. A delete is soft: it can be found again under **View ▾ → Show deleted**, where the same menu has **Restore** and **Delete permanently**.
- **Send risks to the Jira ticket** (**Jira Sync ▾ → Send risks**): everyone can open it and copy; the ticket's assignee, and for a capability also its initiative's assignee, can send. Heads Up writes to Jira only when a person sends.
- **Enroll an initiative:** path B.

If the user cannot do something, name who can (by name from `assignee_name`) rather than saying it is not allowed.

## Path F: all my initiatives

For a user who covers several initiatives. Match the user's full name exactly against `assignee_name` on the `Jira cache` rows whose `type` is Initiative (leave out `DEMO-` keys and initiatives Done in Jira). One person assigned to many initiatives is the normal case; list all of them as they are. Ask the user to confirm the name only when only a partial name was given and it matches more than one distinct `assignee_name`. A TPM who covers initiatives is often not their Jira assignee, so if no initiative matches, also match the name against `assignee_name` on Capability rows and list the initiatives those capabilities link to (from `l1_keys`), saying they were found through the user's capabilities. If that finds nothing either, ask for the keys of the initiatives they cover, and use those. For each matching initiative, work out its state from [Reading the state](#reading-the-state), and list its capabilities that are missing a ledger, leaving out capabilities Done in Jira (they never get one): split each capability's `l1_keys` on commas and match the initiative key exactly, never as a substring (`TPMO-90` must not match `TPMO-901`).

Show one row per initiative, then one line on what to do first:

| Initiative | State | Capabilities missing a ledger | Next action |
| --- | --- | --- | --- |
| TPMO-9001 Example initiative | Enrolled | TPMO-9004 | Refresh L2 links (path C) |
| TPMO-9010 Second initiative | Not enrolled | none | Enroll it (path B) |

A TPM covering many initiatives is usually not the one logging every risk. The expected pattern is that team members log risks on their capability's ledger and the TPM reviews them as a first filter, raising what the L1 lead should see. So the first steps are to enroll every initiative and share the app link (see the Links section of `heads_up_config.md`) with the capability owners.

## Path G: contributing to someone else's ledger

For someone who owns no capability but was asked by an owner (a TPM, or a capability's assignee) to add risks: an engineering manager, a product manager, an engineer.

1. **Confirm the ledger and its owner.** Echo the capability or initiative and its assignee by name, as in step 3 of the [Instructions](../SKILL.md#instructions). If it is not enrolled, or the capability has no ledger, the owner fixes that first (paths B and C); name them.
2. **Say what they can do.** Anyone signed in can create and edit any risk on an enrolled ledger, so they can open the ledger's link and choose **＋ New risk**, or have `tpm-heads-up-write` draft risks from their notes. They can accept their own drafts one at a time; Bulk accept is only for the ledger's or initiative's assignee. They can raise a risk to L1 or mark it materialized like anyone else.
3. **Say what is the owner's.** Deleting a risk someone else logged, and Bulk accept, belong to the capability's or initiative's assignee.
4. **Suggest telling the owner.** Adding or raising a risk notifies nobody, so the contributor should tell the owner what they logged.

Then finish as in [Finishing](#finishing).

## Ledger notices

A capability tab can carry a notice: **Orphaned** (not linked to an initiative in Jira; it stays where it was until linked again), **Moved out** (linked in Jira to an initiative that is not on Heads Up), or **Done in Jira**. When a capability is linked to a different enrolled initiative, it moves there with its risks. The assignee of an orphaned capability, or of its last initiative, can archive its ledger.

## Finishing

End any onboarding or RAID log flow with all five:

1. **Where to go:** a direct link to the ledger (`?l2=` for a capability, `?l1=` for an initiative; see the Links section of `heads_up_config.md`); opening it is what loads any drafts. Heads Up is a standalone app today, not part of the initiative dashboard.
2. **How drafts are accepted:** **Accept** on each draft, or **Bulk accept** for the ledger's or initiative's assignee when 3 or more are waiting.
3. **Expiry:** a draft not accepted or rejected within 14 days expires.
4. **Who accepts:** the user can accept their own drafts one at a time. When they are not the assignee, also name the assignee, from `assignee_name`, who sees the drafts too and is the only one with Bulk accept.
5. **One source of truth:** suggest retiring or redirecting wherever the user tracked risks before, so there is one place to look.

## Step details

The long form of steps 2 to 5 in [SKILL.md](../SKILL.md#instructions).

- **Step 2, read the state.** Read the `Ledgers` tab, then the `Jira cache` tab, and use header names, never column positions (see [Reading the state](#reading-the-state)). Save both to files and let `scripts/ledger_state.ts` work out the state, as `script_steps.md` says, instead of reading the whole Jira cache tab: not in Jira, in Jira but not enrolled, enrolled, a capability missing a ledger, or archived. For path F, find the user's initiatives by name instead, as in [Path F](#path-f-all-my-initiatives), and work out each one's state. Use only these two tabs.
- **Step 3, confirm the structure, then give the next action.** Before any next action, echo what you read: the initiative's key and name, its assignee by name (`assignee_name`), and each of its capabilities with its ledger status (enrolled, missing ledger, or Done in Jira). Ask the user to confirm it is the right initiative (for path F, that the list is the right set of initiatives). Then give the next action for the state and the user's role, from this file: the exact place to click in the app, who can do it if the user cannot, and what to expect. Link the initiative or capability (see the Links section of `heads_up_config.md`). For path F, show one row per initiative instead (see [Path F](#path-f-all-my-initiatives)).
- **Step 4, look for elevated risks in Jira.** Run this step for paths A, C and D only; on other paths, offer it in one line instead. For one initiative whose structure is confirmed, read the description of the initiative's ticket and of each capability's ticket (the `Tickets for the elevated-risks check` line), save the results to files, and let `scripts/elevated_risks.ts` find their **Elevated Risks & Issues** sections as in `moving_a_raid_log.md` (Elevated risks in Jira) and `script_steps.md`. If any hold real items, say how many on which tickets, leaving out lines Heads Up already sent. Offer to bring in the items whose ledger exists (path D). List items on a capability that is missing its ledger separately, with two choices: get the ledger first (path C), or put them on the initiative's ledger now and move them later. If the initiative is not enrolled yet, say they can be brought in once it is. If no ticket holds real items, say so in one line. For path F, skip this step and offer it for the one initiative the user picks. If the Atlassian MCP is not available, skip this step and say that Jira could not be checked.
- **Step 5, a RAID log or Jira's elevated risks (path D).** Confirm the target ledger exists (the initiative is enrolled and, for a capability's items, that capability has its ledger), then follow `moving_a_raid_log.md`: prepare the source and hand it to `tpm-heads-up-write`, which shows a plan and waits for the user's yes before it writes anything. Explain how the drafts get accepted (Accept per draft, Bulk accept for the assignee).
