# Onboarding paths

Contents: [Reading the state](#reading-the-state) · [Path A: where it stands](#path-a-where-it-stands) · [Path B: enroll an initiative](#path-b-enroll-an-initiative) · [Path C: a new capability ledger](#path-c-a-new-capability-ledger) · [Path E: who can do what](#path-e-who-can-do-what) · [Ledger notices](#ledger-notices)

Heads Up has two levels. An **initiative** (L1, a TPMO initiative in Jira) has its own ledger for risks about the whole initiative, and it shows the capability risks raised to it. Every **capability** (L2, an epic linked to the initiative in Jira) has exactly one ledger. Heads Up follows Jira: it never changes Jira on its own, and it never deletes a ledger or a risk because of a change in Jira.

## Reading the state

Read by header name. Tabs and columns used:

| Tab          | Columns                                                                                                | Tells you                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `Ledgers`    | `ledger_key`, `ledger_type` (L1 or L2), `name`, `assignee_name`, `l1_key`, `link_state`, `jira_status` | which keys are enrolled, who is assigned, whether a ledger is Archived |
| `Jira cache` | `key`, `type` (Initiative or Capability), `name`, `status_category`, `assignee_name`, `l1_keys`        | initiatives and capabilities in Jira, enrolled or not                  |

Keys starting `DEMO-` are made-up initiatives used for demos; do not onboard real users onto them.

Check these in order; the first that matches is the state.

| State                                                                              | How you see it                                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `Ledgers` row with `link_state` Archived                                           | **Archived**: its tab is gone and its risks no longer count                                 |
| `Ledgers` row with `jira_status` Done                                              | **Enrolled, Done in Jira**: it keeps its ledger and risks, with a Done in Jira notice       |
| Initiative or capability in `Ledgers`                                              | **Enrolled**                                                                                |
| Capability in `Jira cache` with `status_category` Done, no `Ledgers` row           | **Done in Jira**: it does not get a ledger, and Refresh L2 links will not add one           |
| Capability in `Jira cache` with an enrolled `l1_keys` initiative, no `Ledgers` row | **Missing ledger**: see path C                                                              |
| In `Jira cache`, not in `Ledgers`                                                  | **Not enrolled** (an initiative), or a capability whose initiative is not enrolled (path B) |
| In neither tab                                                                     | **Not found**. Check the key, or that it is a TPMO initiative or a capability linked to one |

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
- **Delete, restore or permanently delete a risk:** the person who logged it, and the assignee of its capability or its initiative. A delete is soft: it can be found again under **View ▾ → Show deleted**.
- **Send risks to the Jira ticket** (copy and send): everyone can copy; the ticket's assignee, and for a capability also its initiative's assignee, can send. Heads Up writes to Jira only when a person chooses Send.
- **Enroll an initiative:** path B.

If the user cannot do something, name who can (by name from `assignee_name`) rather than saying it is not allowed.

## Ledger notices

A capability tab can carry a notice: **Orphaned** (not linked to an initiative in Jira; it stays where it was until linked again), **Moved out** (linked in Jira to an initiative that is not on Heads Up), or **Done in Jira**. When a capability is linked to a different enrolled initiative, it moves there with its risks. The assignee of an orphaned capability, or of its last initiative, can archive its ledger.
