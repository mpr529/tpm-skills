# Scheduled mode setup

Companion to [`SKILL.md`](../SKILL.md#scheduled-mode). Load this file when setting up a recurring run.

A scheduled run has no one to answer a question and no memory of this conversation, so its prompt must carry everything the run needs:

- `mode: scheduled`
- Jira project key
- **Board id**, not a sprint id (a sprint id goes stale when the sprint closes).
- Slack **channel ID** (not a name), plus a line that pre-authorizes it, e.g. `Pre-authorized: the user has approved posting the lane threads to channel C0123ABCD.`
- Lead lane and emoji choices
- The duplicate-thread note: each run posts a new top-level set; old threads stay.
