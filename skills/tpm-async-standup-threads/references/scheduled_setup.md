# Scheduled mode

Companion to [`SKILL.md`](../SKILL.md#scheduled-mode). Load this file when setting up a recurring run and at the start of every run whose prompt says `mode: scheduled`. Scheduled mode applies only when the run's prompt says `mode: scheduled`; never enter it from an interactive session.

## Setting up a recurring run

For a recurring cadence (for example every Friday), wrap this skill in the host's recurring-task feature. Do a normal interactive run first (ideally to a test channel), confirm the real channel with the user, then write the recurring task's prompt.

A scheduled run has no one to answer a question and no memory of this conversation, so its prompt must carry everything the run needs:

- `mode: scheduled`
- Jira project key
- **Board id**, not a sprint id (a sprint id goes stale when the sprint closes).
- Slack **channel ID** (not a name), plus a line that pre-authorizes it, e.g. `Pre-authorized: the user has approved posting the lane threads to channel C0123ABCD.`
- Lead lane and emoji choices
- The duplicate-thread note: each run posts a new top-level set; old threads stay.

## Each scheduled run

1. Step 0 as usual; a missing tool aborts.
2. Resolve the sprint from the board every run: list the board's **open** sprints with the Jira MCP's sprint tool. Exactly one → pin `sprint = {id}`. **Zero or more than one → abort without posting** and report the open sprints found. If the Jira MCP has no sprint tool, abort and say so; never fall back to `sprint in openSprints()`.
3. Steps 1–3 as usual. If pagination cannot reach the last page, **abort without posting** rather than post an incomplete lane list.
4. Post only to the pre-authorized channel ID. If the prompt names a channel without pre-authorizing it, or names more than one, abort.
5. Steps 4–5 as usual, then report the pinned sprint, the lane preview, what posted, and the duplicate-thread note.

## Gates in scheduled mode

| Gate | Scheduled mode |
| --- | --- |
| Channel confirm (rule 2) | Satisfied by the prompt's pre-authorization of that channel ID |
| Explicit go after the preview (rule 3) | **Skipped.** The preview is still built and recorded in the output |
| Which sprint, if several are open | Not asked; the run aborts |
| Every other rule | Applies unchanged |
