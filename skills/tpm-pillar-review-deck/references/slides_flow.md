# Google Slides flow

How the batch files from [`scripts/build_requests.ts`](../scripts/build_requests.ts) become the review deck. The script writes the requests; the main agent copies the template and finishes the deck, and one sub-agent sends the batches and checks the slides, so the batch JSON and the thumbnails stay out of the main agent's context. Where the host cannot start a sub-agent, the main agent follows the [sub-agent brief](#sub-agent-brief) itself. To change a deck the skill already built, follow [Update an existing deck](#update-an-existing-deck) instead; never copy the template again to change a deck.

**Tools.** Google Drive MCP `copy_file` and the Drive search tool. Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. Match a tool by the name after the last `__`; the prefix depends on the host. If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write.

1. **Copy the template.** `copy_file` with `fileId` = the template id (`template_contract.md`), `title` = the approved title, and `parentId` = the folder approved in Step 10: the pillar's `<YYYY>` year folder (`data_sources.md`, Pillar folder), created first with `create_file` when the TPM agreed to it, else the pillar folder; for a pillar with no folder, the previous deck's folder, else omit it for My Drive. Keep the returned `id` as the `presentationId`. Edit only this copy. Do not write to the template or the previous deck, trash any file, or share anything.
2. **Check the copy.** `read_presentation` with `fields` `["slides.objectId"]`. The ids must equal `plan.json` `templatePages`, in order. If they differ, the template has changed: stop and tell the user. Do not send a batch.
3. **Write a checklist** such as `work/check.md`, one line per `plan.json` slide. Tick a line only after that slide's latest thumbnail was viewed.
4. **Send the batches and check the slides through one sub-agent.** The batches must go in `plan.json` order, one at a time: `batch-01.json` builds the table rows and appendix slides the later batches write into, and row and text inserts are not idempotent, so the batches are never split between sub-agents or sent in parallel. Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the [sub-agent brief](#sub-agent-brief), listing every `plan.json` `batches` file in order and every `plan.json` slide to view, with no write control. Wait for its answer: one line per batch, then one line per slide. Update the checklist from the slide lines. Do not open the batch files yourself.
   - A failed batch applies nothing, and the sub-agent stops there and quotes the error. The partly filled copy still lives under the approved title and can be mistaken for a real review deck on the next search, so ask the TPM to trash it or rename it (for example `DO NOT USE — partial fill`) before you continue. Fix `review.json`, rebuild into a new folder, run Step 10 again, and copy the template only after the TPM approves. Use `<title> (2)`, `(3)`, and so on for each new copy, the same rule as when the title already exists. Row and text inserts are not idempotent, so never resend a batch to a deck that already took part of the run.
   - A `result not seen` line means the sub-agent could not tell whether that batch applied. Read the batch's pages yourself (`read_slide_page`); if its text is there, start the sub-agent again with only the batches after it. Otherwise treat it as a failed batch. Never resend a batch to this copy.
5. **Fill the speaker notes.** Read the new deck as in [Update an existing deck](#update-an-existing-deck), step 1, run `build_requests.ts --data review.json --deck deck.json --only notes --out-dir work/notes`, and send its batches as in that section's step 2. Its change list is only the notes, so it needs no second approval. The notes do not show on a thumbnail, so step 4's check stands.
6. **Act on the check.** For a `thumbnail not viewed` line, view that thumbnail yourself as in the brief's step 3, or report the slide as not viewed. For each slide line that reports a problem (text that spills or is cut off, leftover `{{TOKENS}}` or template placeholders, rows out of order, wrong colors): if a slide is wrong, fix `review.json` and update the deck in place as in [Update an existing deck](#update-an-existing-deck); do not patch elements by hand. If the fill stopped partway, ask the TPM to trash or rename the broken copy, fix `review.json`, rebuild, get Step 10 approval again, and copy the template into a new file with the next `(N)` suffix.
7. **Never** read OAuth tokens, the Keychain, `state.vscdb`, or the `.google_workspace_mcp` folder in the home directory, or call Google's REST API yourself. The thumbnail download is the only curl.
8. **Report** the link `https://docs.google.com/presentation/d/<presentationId>/edit` and one line per slide from the checklist: `Slide N: thumbnail viewed` (with what you fixed, if anything) or `Slide N: not viewed`.

## Update an existing deck

1. **Read the deck.** `read_presentation` with `presentationId` = the deck's id and these `fields`, then save the result unchanged as `deck.json`:

   ```json
   [
     "presentationId",
     "title",
     "revisionId",
     "slides(objectId,pageElements(objectId,shape(text(textElements(textRun(content)))),table(rows,columns,tableColumns(columnWidth),tableRows(tableCells(location,columnSpan,text(textElements(textRun(content))))))),slideProperties(notesPage(notesProperties(speakerNotesObjectId),pageElements(objectId,shape(text(textElements(textRun(content))))))))"
   ]
   ```

   Read the deck again before every rebuild. A snapshot goes stale as soon as anyone edits the deck. A read without the `slideProperties` part leaves the speaker notes out, and the update skips them.

2. **Send each batch in `plan.json` order**, unchanged, to `plan.json` `presentationId`, through one sub-agent with the [sub-agent brief](#sub-agent-brief): every `plan.json` `batches` file in order, the slides to view from step 4 below, and the write control `{ "requiredRevisionId": "<plan.json requiredRevisionId>" }`, which goes with the first batch only. The speaker-notes batches of a new deck (step 5 above) go the same way with no slides to view. If the first batch is rejected because the revision changed, someone edited the deck after you read it: read it again, rebuild, and show the change list again. A plan with no batches has nothing to send.
3. **If a later batch fails**, quote the error, read the deck again, and rebuild. An update compares the deck with `review.json`, so the rebuild lists only what is still left; show it to the TPM and send it. Never resend an old batch.
4. **Check every changed slide.** The sub-agent in step 2 views the thumbnail of each slide named in `plan.json` `changes` (its `slide` number), plus the agenda when slides were added. If a slide is wrong, fix `review.json` and rebuild from a fresh read; do not patch elements by hand.
5. **Report** the link and one line per changed slide: `Slide N: thumbnail viewed` or `Slide N: not viewed`.

## Sub-agent brief

Give the sub-agent this text, with the values in angle brackets filled in:

You fill Google Slides deck `<presentationId>` for the pillar review deck skill and then check its slides. Batches, in this order: `<batch file paths, in plan.json order>`; `<plan.json path>` lists the pages each one writes. Slides to view: `<list of "N objectId", or none>`. Write control for the first batch: `<{"requiredRevisionId": "…"} or none>`. Your check folder is `<work>/check/`.

1. Send the batches one at a time, in the order given, each only after the previous one's result. Read the batch file and call `update_presentation` with `presentationId` and the file's JSON array as `requests`, exactly as written: do not edit, reformat, shorten, merge, reorder or retype any part of it, and do not write a request yourself. Pass the write control as the `writeControl` parameter of the first call only, when one is given.
2. If a call fails, quote the error and stop: send no later batch and do not send that one again, because row and text inserts are not idempotent. If you did not see a batch's result, call `read_slide_page` for one of the pages `plan.json` lists for it; if the batch's text is there, it applied, so go on with the next batch. If it lists no pages, or the text is not there, stop and report `result not seen`.
3. After the last batch, for each slide to view, call `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`, download the `contentUrl` right away with `curl -s -o <check folder>/thumb-NN.png "<contentUrl>"` (it expires in about 30 minutes), and open the PNG. Look for text that spills or is cut off, leftover `{{TOKENS}}` or template placeholders such as `[L2 capability]`, rows out of order, and wrong colors. View no thumbnail when a batch failed or its result was not seen.

Never read OAuth tokens, the Keychain, `state.vscdb` or the `.google_workspace_mcp` folder, call Google's REST API yourself (the thumbnail download is the only curl), or change anything in the deck except by sending your batch files. Answer with one line per batch, then one line per slide, and nothing else: `batch-NN: sent`, `batch-NN: failed: <error>` or `batch-NN: result not seen`; then `Slide N (<objectId>): thumbnail viewed; <"looks right" or what is wrong, where>` or `Slide N (<objectId>): thumbnail not viewed: <why>`.
