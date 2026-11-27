# Google Slides flow

How the batch files that `scripts/slides_requests.ts` writes become a Google Slides deck. The script does the layout math and writes the `update_presentation` requests; you create the file, send the batches, and check the slides.

<!-- shared-block:google-slides-flow -->

**Tools.** Google Drive MCP `create_file`, and the Drive search tool (`search_files` on the claude.ai Google Drive connector, which takes a query string such as `title = '<title>' and mimeType = 'application/vnd.google-apps.presentation'`; `search` on servers that have it). Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. The prefix depends on the host, so match the tool by the name after the last `__`: `mcp__google-drive__create_file` for a local server in Claude Code, `mcp__<connector id>__create_file` for a claude.ai connector, the bare name in Cursor. If either server is missing or not signed in, stop and tell the user. Do not fall back to a PPTX.

If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write. The rules below are the ones this flow depends on.

**Build.** `slides_requests.js` writes `plan.json` and one `batch-NN.json` per slide into `--out-dir`. Each batch file is a bare JSON array: send it as `requests`, unchanged. Slides objects have fixed ids (`<prefix>NN-MM`), so a repeated batch fails on the duplicate id instead of adding a second copy.

1. **Create the deck.** `create_file` with `title` (the title the skill's SKILL.md names, else `plan.json` `title`), `contentMimeType` `application/vnd.google-apps.presentation`, no content, and `parentId` when the skill names a folder. Keep the returned `id` as the `presentationId` and its link. Edit only this file: do not make a replacement, do not trash it, and do not share it.
2. **Note the starting slides.** `read_presentation` with `fields` `["slides.objectId"]`. A new deck holds one blank title slide; keep its id.
3. **Send each batch, in `plan.json` order.** One `update_presentation` call per `batch-NN.json`, with `presentationId` and the file's contents as `requests`. Send them yourself in this chat, not through a subagent. Do not edit, reformat, merge, or reorder requests, and do not write a batch by hand.
   - A failed batch applies nothing. If the API calls a request invalid, quote the JSON you sent, fix the data file, rebuild, and send that batch again.
   - If you did not see a batch's result, `read_slide_page` for that slide's `objectId` first. If the slide exists, do not send the batch again.
4. **Speaker notes.** When a `plan.json` slide has `notes`: `read_slide_page` for it with `fields` `["slideProperties.notesPage.notesProperties.speakerNotesObjectId"]`, then `update_presentation` with one `insertText` into that object id.
5. **Delete the starting slides.** After the last batch, one `update_presentation` with `{"deleteObject": {"objectId": "<starting slide id>"}}` for each id from step 2.
6. **Check every slide.** The API reports no error when text spills, a shape covers text, or something runs off the page.
   - Before the first batch, write a checklist file such as `/tmp/<presentationId>-check.md` with one line per slide. Tick a line only after you have viewed that slide's latest thumbnail.
   - `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`. Download the returned `contentUrl` with curl right away (it expires in about 30 minutes) and open the PNG. Look for text that spills or is cut off, repeated text, shapes covering text, missing elements, and wrong colors or fonts.
   - `read_presentation` with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.style.fontFamily","slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.style.fontFamily"]` and report the font you read, not the one intended.
   - If a slide is wrong, fix the data or report the problem. Do not hand-edit batches or patch elements one by one.
7. **Never** read OAuth tokens, the Keychain, `state.vscdb`, or the `.google_workspace_mcp` folder in the home directory; call Google's REST API yourself (the thumbnail download is the only curl); or upload a file through Drive to stand in for a failed update.
8. **Report** the deck link (`https://docs.google.com/presentation/d/<presentationId>/edit`) and one line per slide: `Slide N: thumbnail viewed; fixed <what>` or `Slide N: not viewed`. Say nothing about a slide you did not view.

<!-- /shared-block:google-slides-flow -->

## What the Slides version cannot match

- **Page size.** A Drive-created deck is 10 × 5.625 in and the API cannot resize it. The layout is authored on 13.33 × 7.5 in and scaled by 0.75, so proportions are unchanged and every point size is 25% smaller.
- **Corner radius.** Slides offers one rounded-rectangle radius (16.7% of the short side). Cards and pills both use it, so small radii come out square and pills have rounded corners instead of round ends. The full capsule shape (`FLOWCHART_TERMINATOR`) is rejected by the Slides MCP.
- **Letter spacing.** The API has no character spacing, so tracked capitals render untracked.
- **Text insets.** The API cannot change a text box's inset. Each box is grown to cancel Slides' default, so text lands where authored.
- **Link color.** Slides draws hyperlinks in the theme's link color, not the run color.
- **Table cells.** The summary and epics lists are Slides tables. Slides pads cells by 0.1 in at the sides and 0.05 in above and below and the API cannot change it, so rows never get shorter than their text plus that padding, and the old gaps between rows are drawn as cream borders.
- **Images.** A slide image needs a public `https` URL; local files cannot be uploaded through the MCP. Brand images appear only when an `--assets` file supplies them.
- **Font.** Adelle Sans is not available in Slides; the deck uses Roboto.
