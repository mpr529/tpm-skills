# Paging the board

The agent instructions are in [SKILL.md](../SKILL.md). This file is Step 3: fetching every item and subitem of the board into files, so the pages never pass through the main agent's context. Pagination follows a cursor, so one sub-agent fetches the pages in order; there is nothing to run in parallel.

## Start the pager

Make an empty folder `$WORK/pages`. Start one sub-agent (Claude Code: the Agent tool, general-purpose, which can call the Monday MCP; Cursor: the Task tool) with the brief below, filling in the board id, the column ids from Step 2 (parent owner, status and timeline; subitem owner, status, timeline and date) and the folder. Wait for its answer.

> Read the schema of `get_board_items_page` (Claude Code: `mcp__monday__get_board_items_page`; Cursor: the same tool on the Monday MCP server, often listed as `user-monday`). Call it with `boardId: <BOARD_ID>`, `includeColumns: true`, `columnIds: [<COLUMN_IDS>]`, `includeSubItems: true`, `subItemLimit: 100`, `includeGroup: false` and `limit: 100`. Write each result unchanged to `<WORK>/pages/page-001.json`, `page-002.json` and so on; if the host saved the result to a file, copy that file. For the next page pass `cursor` set to the previous result's `nextCursor` and keep every other argument the same; stop when `has_more` is false or `nextCursor` is null. On `REQUEST_MAX_COMPLEXITY_EXCEEDED`, halve `limit` and retry the same cursor, at most twice per page. Never call a tool that creates, changes or deletes anything on Monday. Do not summarize, filter or retype items. Answer with one line of JSON only: `{"pages": <files written>, "items": <top-level items seen>, "complete": true|false, "limit": <last limit>, "error": "<message, or empty>"}`.

## Check the answer

- `complete` is true and `$WORK/pages` holds `pages` files: go to Step 4.
- `complete` is false, or the file count differs: start the pager once more into a new empty folder (`$WORK/pages-2`) with `limit: 50`, and use that folder. If it fails again, stop and report the `error`; never classify a board that was only partly fetched.
- Do not open the page files to check them; `classify_board.ts` reads them and fails on a file that is not a saved page.

## Without sub-agents

Where the host cannot start a sub-agent, page the board yourself with the same arguments, writing each result unchanged to the next `page-NNN.json` file as the brief says, and do not restate items in the conversation.
