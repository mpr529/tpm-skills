# Google Slides flow

How the batch file that `scripts/slides_requests.ts` writes becomes a Google Slides deck. The agent instructions are in [SKILL.md](../SKILL.md); read this file before Step 8. The script does the layout math and writes the `update_presentation` requests; the main agent creates the file and finishes it, and one sub-agent sends the batch and checks the slide.

The slide's batch is 17 to 35 KB of JSON, and the check adds a thumbnail. A sub-agent sends and checks it, so neither enters the main agent's context, and `scripts/verify_slide.ts` compares the slide with its batch. Where the host cannot start a sub-agent, the main agent follows the brief itself.

<!-- shared-block:google-slides-tools -->

**Tools.** Google Drive MCP `create_file`, and the Drive search tool (`search_files` on the claude.ai Google Drive connector, which takes a query string such as `title = '<title>' and mimeType = 'application/vnd.google-apps.presentation'`; `search` on servers that have it). Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. The prefix depends on the host, so match the tool by the name after the last `__`: `mcp__google-drive__create_file` for a local server in Claude Code, `mcp__<connector id>__create_file` for a claude.ai connector, the bare name in Cursor. If either server is missing or not signed in, stop and tell the user. Do not fall back to a PPTX.

If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write. The rules below are the ones this flow depends on.

<!-- /shared-block:google-slides-tools -->

**Build.** The request builder writes `plan.json` and `batch-01.json` into `--out-dir` (`$WORK/slides`). The batch file is a bare JSON array: send it as `requests`, unchanged. Slides objects have fixed ids (`sprint01-MM`), so a repeated batch fails on the duplicate id instead of adding a second copy.

## Main agent

Read `plan.json`, but do not open the batch file yourself; the sub-agent reads it.

1. **Create the deck.** `create_file` with `title` (the Step 6 title), `contentMimeType` `application/vnd.google-apps.presentation`, no content, and `parentId` the `Sprint Reviews` folder id. Keep the returned `id` as the `presentationId` and its link. Edit only this file: do not make a replacement, do not trash it, and do not share it.
2. **Note the starting slides.** `read_presentation` with `fields` `["slides.objectId"]`. A new deck holds one blank title slide; keep its id.
3. **Start the sub-agent.** Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, the values filled in, and wait for its one line. Where the host cannot start a sub-agent, follow the brief yourself.
4. **Redo what failed**, at most two attempts; after that, stop and report the slide.
   - **No answer, or `not sent` with an error that looks transient** (a timeout, a rate limit, a server error): the slide is not in the deck yet. Send the brief again.
   - **`sent`, but `verify` found a difference, and the batch is right** (a copy mistake): delete the slide with one `update_presentation` `{"deleteObject": {"objectId": "sprint01"}}` and send the brief again, from the unchanged batch.
   - **The batch is wrong** (a thumbnail problem, or `not sent` because the API called a request invalid): fix `slide.json`, rebuild with `slides_requests.ts`, delete the slide if it is in the deck, and send the brief again. Do not patch elements one by one.

   The only deletes this flow sends are these, of the slide this run created, and the starting slide.

5. **Speaker notes.** When the `plan.json` slide has `notes`: `read_slide_page` for it with `fields` `["slideProperties.notesPage.notesProperties.speakerNotesObjectId"]`, then `update_presentation` with one `insertText` into that object id.
6. **Delete the starting slides.** One `update_presentation` with `{"deleteObject": {"objectId": "<starting slide id>"}}` for each id from step 2.
7. **Never** read OAuth tokens, the Keychain, `state.vscdb`, or the `.google_workspace_mcp` folder in the home directory; call Google's REST API yourself (the thumbnail download is the only curl); or upload a file through Drive to stand in for a failed update.
8. **Report** the deck link (`https://docs.google.com/presentation/d/<presentationId>/edit`) and the slide line: `Slide 1: verified; thumbnail viewed` with anything fixed, or `Slide 1: not viewed` and why. Do not call the slide checked when no thumbnail was viewed.

## Sub-agent brief

Give the sub-agent this text, with the values in angle brackets filled in:

You add one slide to Google Slides deck `<presentationId>` for the sprint review slide skill and check it. Your slide: `1 sprint01 <WORK>/slides/batch-01.json`. The verify script is `<skill-dir>/scripts/verify_slide.ts`, and your check folder is `<WORK>/check/`. For each slide:

<!-- shared-block:google-slides-subagent-check -->

1. Read the batch file. Call `update_presentation` with `presentationId` and the file's JSON array as `requests`, exactly as written: do not edit, reformat, shorten, merge, reorder or retype any part of it, and do not write a request yourself. If the call fails, quote the error and stop on this slide. If you did not see the result, call `read_slide_page` for the slide first; if the slide exists, do not send the batch again.
2. Call `read_slide_page` with `pageId` the slide's objectId and `fields` `["objectId","pageElements.objectId","pageElements.shape.text.textElements.textRun.content","pageElements.shape.text.textElements.textRun.style.fontFamily","pageElements.table.tableRows.tableCells.text.textElements.textRun.content","pageElements.table.tableRows.tableCells.text.textElements.textRun.style.fontFamily"]`. Save the result unchanged to `page-NN.json` in the check folder (if it was saved to a file for you, use that file). Run `node <skill-dir>/scripts/verify_slide.ts --batch <batch file> --page <page file>` and keep its output lines.
3. Call `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`, download the `contentUrl` right away with `curl -s -o <check folder>/thumb-NN.png "<contentUrl>"` (it expires in about 30 minutes), and open the PNG. Look for text that spills or is cut off, repeated text, shapes covering text, missing elements, and wrong colors or fonts.

Never read OAuth tokens, the Keychain, `state.vscdb` or the `.google_workspace_mcp` folder, call Google's REST API yourself (the thumbnail download is the only curl), or change anything in the deck except by sending your batch files. Answer with one line per slide and nothing else: `Slide N (<objectId>): sent; verify ok; thumbnail viewed; <"looks right" or what is wrong, where>`, with the verify lines in place of `verify ok` when it found a problem, `not sent: <error>` when the batch failed, or `thumbnail not viewed: <why>`.

<!-- /shared-block:google-slides-subagent-check -->

## What the Slides version cannot match

- **Page size.** A Drive-created deck is 10 × 5.625 in and the API cannot resize it. The layout is authored on 13.33 × 7.5 in and scaled by 0.75, so proportions are unchanged and every point size is 25% smaller.
- **Corner radius.** Slides offers one rounded-rectangle radius (16.7% of the short side). Cards and pills both use it, so small radii come out square and pills have rounded corners instead of round ends. The full capsule shape (`FLOWCHART_TERMINATOR`) is rejected by the Slides MCP.
- **Letter spacing.** The API has no character spacing, so tracked capitals render untracked.
- **Text insets.** The API cannot change a text box's inset. Each box is grown to cancel Slides' default, so text lands where authored.
- **Link color.** Slides draws hyperlinks in the theme's link color, not the run color.
- **Images.** A slide image needs a public `https` URL; local files cannot be uploaded through the MCP. Without one the deck shows a text wordmark where a logo would be.
