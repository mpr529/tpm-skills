# Google Slides flow

How the batch files that `scripts/slides_requests.ts` writes become a Google Slides deck. The script does the layout math and writes the `update_presentation` requests; the main agent creates the file and finishes it, and sub-agents send the batches and check the slides.

This skill's flow differs from the shared Google Slides flow the other Slides skills use: the batches are sent and checked by sub-agents, a few slides each, so the batch JSON and the thumbnails never enter the main agent's context, and each slide is compared with its batch by `scripts/verify_slide.ts`. Where the host cannot start sub-agents, the main agent does the sub-agent part itself, slide by slide, in the same order.

**Tools.** Google Drive MCP `create_file`, and the Drive search tool (`search_files` on the claude.ai Google Drive connector, which takes a query string such as `title = '<title>' and mimeType = 'application/vnd.google-apps.presentation'`; `search` on servers that have it). Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. The prefix depends on the host, so match the tool by the name after the last `__`: `mcp__google-drive__create_file` for a local server in Claude Code, `mcp__<connector id>__create_file` for a claude.ai connector, the bare name in Cursor. If either server is missing or not signed in, stop and tell the user. Do not fall back to a PPTX.

If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write. The rules below are the ones this flow depends on.

**Build.** The request builder writes `plan.json`, one `batch-NN.json` per slide and `order.json` into `--out-dir`. Each batch file is a bare JSON array: send it as `requests`, unchanged. Slides objects have fixed ids (`<prefix>NN-MM`), so a repeated batch fails on the duplicate id instead of adding a second copy. Slides adds each new slide at the end, so batches may arrive in any order; `order.json` puts the slides in plan order afterwards.

## Main agent

Do not open the batch files yourself; the sub-agents read them.

1. **Create the deck.** `create_file` with `title` (the `plan.json` `title`), `contentMimeType` `application/vnd.google-apps.presentation`, no content, and `parentId` `FOLDER_ID`. Keep the returned `id` as the `presentationId` and its link. Edit only this file: do not make a replacement, do not trash it, and do not share it.
2. **Note the starting slides.** `read_presentation` with `fields` `["slides.objectId"]`. A new deck holds one blank title slide; keep its id.
3. **Write the checklist.** `$WORK/check.md`, one line per `plan.json` slide: `Slide N (<objectId>): pending`.
4. **Start the sub-agents.** Split the `plan.json` slides into groups of 3 in plan order (the last group may be smaller) and start one sub-agent per group at the same time (Claude Code: the Agent tool, general-purpose, all in one message; Cursor: the Task tool, all in one message). Give each the brief below with the values filled in. Wait for every answer.
5. **Record the answers.** Update each checklist line from its sub-agent's line, then redo what failed, at most two attempts per slide; after that, stop and report the slide.
   - **No answer, or `not sent` with an error that looks transient** (a timeout, a rate limit, a server error): the slide is not in the deck yet. Send its group's brief again for those slides only.
   - **`sent`, but `verify` found a difference, and the batch is right** (a copy mistake): delete that slide with one `update_presentation` `{"deleteObject": {"objectId": "<slide objectId>"}}` and send the brief again for it, from the unchanged batch.
   - **The batch is wrong** (a thumbnail problem, or `not sent` because the API called a request invalid): fix the data (`review.json`, or the asks or Heads Up input) and rebuild with `slides_requests.ts` into a new folder. Slide ids are positional and the other slides are already sent, so use the new batch only when every other `batch-NN.json` and `order.json` in that folder are byte-identical to the sent ones (`cmp`). Then put it in place of the old one, delete the slide if it is in the deck, and send the brief again for it. If anything else changed, stop and report the slide.

   The only deletes this flow sends are these, of slides this run created, and the starting slide. Do not patch elements one by one.

6. **Order the slides.** Send `order.json` as one `update_presentation` call, unchanged. It is a short list of `updateSlidesPosition` requests, safe to send again. Each entry moves one slide, and an id that is not in the deck fails the whole call, so when a slide is still missing after its attempts, send the list without that slide's entry and with `insertionIndex` renumbered 0, 1, 2… in the order left.
7. **Speaker notes.** For each `plan.json` slide with `notes`, and for the slide in `speaker-notes.json`: `read_slide_page` with `fields` `["slideProperties.notesPage.notesProperties.speakerNotesObjectId"]`, then `update_presentation` with one `insertText` into that object id.
8. **Delete the starting slides.** One `update_presentation` with `{"deleteObject": {"objectId": "<starting slide id>"}}` for each id from step 2.
9. **Check the order.** One `read_presentation` with `fields` `["slides.objectId"]`, saved unchanged to `$WORK/order_read.json`, then `node <skill-dir>/scripts/check_order.ts --plan "$WORK/slides/plan.json" --deck "$WORK/order_read.json"`. Exit 0 means the deck holds exactly the plan's slides in plan order; put its line in the checklist. On exit 3, act on each line it prints, then read and check once more:
   - **`is where slide N belongs`:** send `order.json` again, unchanged (or the trimmed list from step 6); it is safe to send again.
   - **`missing slide`:** a slide step 5 gave up on; report it, and do not send `order.json` with its entry.
   - **`extra slide`:** a starting slide step 8 missed is deleted as in step 8; any other extra slide is not this run's, so report it and leave it.

   If the second check still fails, report its lines. Exit 2 means the read was not saved as returned: read again.

10. **Report** the deck link (`https://docs.google.com/presentation/d/<presentationId>/edit`) one line per slide from the checklist: `Slide N: verified; thumbnail viewed` with anything fixed, or `Slide N: not viewed` and why, and the order check line. Say nothing about a slide no sub-agent viewed.

## Sub-agent brief

> You add slides to Google Slides deck `<presentationId>` for the initiative review skill and check each one. Your slides, in this order: `<list of "N objectId batch-file-path">`. The verify script is `<skill-dir>/scripts/verify_slide.ts`; write your files in `<WORK>/check/`. For each slide:
>
> 1. Read the batch file. Call `update_presentation` with `presentationId` and the file's JSON array as `requests`, exactly as written: do not edit, reformat, shorten, merge, reorder or retype any part of it, and do not write a request yourself. If the call fails, quote the error and stop on this slide. If you did not see the result, call `read_slide_page` for the slide first; if the slide exists, do not send the batch again.
> 2. Call `read_slide_page` with `pageId` the slide's objectId and `fields` `["objectId","pageElements.objectId","pageElements.shape.text.textElements.textRun.content","pageElements.shape.text.textElements.textRun.style.fontFamily","pageElements.table.tableRows.tableCells.text.textElements.textRun.content","pageElements.table.tableRows.tableCells.text.textElements.textRun.style.fontFamily"]`. Save the result unchanged to `<WORK>/check/page-NN.json` (if it was saved to a file for you, use that file). Run `node <skill-dir>/scripts/verify_slide.ts --batch <batch file> --page <page file>` and keep its output lines.
> 3. Call `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`, download the `contentUrl` right away with `curl -s -o <WORK>/check/thumb-NN.png "<contentUrl>"` (it expires in about 30 minutes), and open the PNG. Look for text that spills or is cut off, repeated text, shapes covering text, missing elements, and wrong colors or fonts.
>
> Never read OAuth tokens, the Keychain, `state.vscdb` or the `.google_workspace_mcp` folder, call Google's REST API yourself (the thumbnail download is the only curl), or change anything in the deck except by sending your batch files. Answer with one line per slide and nothing else: `Slide N (<objectId>): sent; verify ok; thumbnail viewed; <"looks right" or what is wrong, where>`, with the verify lines in place of `verify ok` when it found a problem, `not sent: <error>` when the batch failed, or `thumbnail not viewed: <why>`.

## What the Slides version cannot match

- **Page size.** A Drive-created deck is 10 × 5.625 in and the API cannot resize it. The layout is authored on 13.33 × 7.5 in and scaled by 0.75, so proportions are unchanged and every point size is 25% smaller.
- **Corner radius.** Slides offers one rounded-rectangle radius (16.7% of the short side). Cards and pills both use it, so small radii come out square and pills have rounded corners instead of round ends. The full capsule shape (`FLOWCHART_TERMINATOR`) is rejected by the Slides MCP.
- **Letter spacing.** The API has no character spacing, so tracked capitals render untracked.
- **Text insets.** The API cannot change a text box's inset. Each box is grown to cancel Slides' default, so text lands where authored.
- **Link color.** Slides draws hyperlinks in the theme's link color, not the run color.
- **Table cells.** Slides pads cells by 0.1 in at the sides and 0.05 in above and below and the API cannot change it, so rows never get shorter than their text plus that padding.
