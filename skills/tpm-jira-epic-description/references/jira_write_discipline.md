# Jira write discipline

> Loaded by [SKILL.md](../SKILL.md) before any Jira write. The skill's own Write gate says what it may change; this file says how to change it safely.

<!-- shared-block:jira-write-discipline -->

## Before writing

1. **Get approval in words.** The user approves a named set of changes, shown as a dry run. Approval covers that set only; ask again for anything found later.
2. **Re-read live Jira right before writing.** Review tables go stale fast: teams close and relink epics while a review is out. Drop or re-confirm any item whose state changed since the dry run.
3. **Never overwrite someone else's edit.** Compare each field with the value the draft was based on. If someone edited it since, hold that item and show the change.
4. **Back up what will be overwritten.** Save current descriptions and statuses to a local file if the host has a file system, or print them in the chat under "Backup", before changing them.
5. **Carry existing links forward.** When replacing a description that holds URLs, keep them under a "References" heading in the new one.
6. **Leave in-flight reorganizations alone.** If an owner is restructuring an area, hold every change under it until they say they are done.

## Writing

- **Order:** move tickets first, then close tickets, then close or park epics last. Closing an epic first strands its open tickets.
- **Status meanings:** Declined means won't do. Inactive means parked, with the tickets kept in place. Done means shipped. Read the target status names with `jira_get_transitions`; they differ by project.
- **Links:** the upward link is `Contents` (the child "partly makes up" the parent). A plain relationship is the link type named "Related". Create a new link before deleting the old one.

## After writing

1. **Verify by re-reading.** For example, `key in (KEYS) AND status != <target>` returns nothing. A tool reporting success is not verification.
2. **Report every change:** what changed (from → to), link ids, who approved it, and how to undo it.
3. **Write every ticket as `KEY (Summary)`** in dry runs, reports and logs.

## Undoing a change

- **Status:** transition back to the old status.
- **Epic Link:** set the epic link back to the old epic.
- **Links:** delete the added link ids and recreate any deleted ones.
- **Descriptions:** restore from the backup.

<!-- /shared-block:jira-write-discipline -->
