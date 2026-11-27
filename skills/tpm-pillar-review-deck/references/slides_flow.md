# Google Slides flow

How the batch files from [`scripts/build_requests.ts`](../scripts/build_requests.ts) become the review deck. The script writes the requests; you copy the template, send the batches, and check the slides. To change a deck the skill already built, follow [Update an existing deck](#update-an-existing-deck) instead; never copy the template again to change a deck.

**Tools.** Google Drive MCP `copy_file` and the Drive search tool. Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. Match a tool by the name after the last `__`; the prefix depends on the host. If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write.

1. **Copy the template.** `copy_file` with `fileId` = the template id ([template_contract.md](template_contract.md)), `title` = the approved title, and `parentId` = the previous deck's folder when there is one (else omit it for My Drive). Keep the returned `id` as the `presentationId`. Edit only this copy. Do not write to the template or the previous deck, trash any file, or share anything.
2. **Check the copy.** `read_presentation` with `fields` `["slides.objectId"]`. The ids must equal `plan.json` `templatePages`, in order. If they differ, the template has changed: stop and tell the user. Do not send a batch.
3. **Write a checklist** such as `work/check.md`, one line per `plan.json` slide. Tick a line only after viewing that slide's latest thumbnail.
4. **Send each batch in `plan.json` order.** One `update_presentation` call per `batch-NN.json`, with the file's array as `requests`. Send them yourself in this chat, unchanged: do not edit, merge, reorder, or hand-write requests.
   - A failed batch applies nothing. Quote the error. The partly filled copy still lives under the approved title and can be mistaken for a real review deck on the next search, so ask the TPM to trash it or rename it (for example `DO NOT USE — partial fill`) before you continue. Fix `review.json`, rebuild into a new folder, run Step 10 again, and copy the template only after the TPM approves. Use `<title> (2)`, `(3)`, and so on for each new copy, the same rule as when the title already exists. Row and text inserts are not idempotent, so never resend a batch to a deck that already took part of the run.
   - If you did not see a batch's result, `read_slide_page` one of its pages first. If the batch's text is there, do not send it again.
5. **Fill the speaker notes.** Read the new deck as in [Update an existing deck](#update-an-existing-deck), step 1, run `build_requests.ts --data review.json --deck deck.json --only notes --out-dir work/notes`, and send its batches as in that section's step 2. Its change list is only the notes, so it needs no second approval.
6. **Check every slide.** `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`, download the `contentUrl` with curl right away (it expires in about 30 minutes), and open the PNG. Look for text that spills or is cut off, leftover `{{TOKENS}}` or template placeholders such as `[L2 capability]`, rows out of order, and wrong colors. If a slide is wrong, fix `review.json` and update the deck in place as in [Update an existing deck](#update-an-existing-deck); do not patch elements by hand. If the fill stopped partway, ask the TPM to trash or rename the broken copy, fix `review.json`, rebuild, get Step 10 approval again, and copy the template into a new file with the next `(N)` suffix.
7. **Never** read OAuth tokens, the Keychain, `state.vscdb`, or the `.google_workspace_mcp` folder in the home directory, or call Google's REST API yourself. The thumbnail download is the only curl.
8. **Report** the link `https://docs.google.com/presentation/d/<presentationId>/edit` and one line per slide: `Slide N: thumbnail viewed` (with what you fixed, if anything) or `Slide N: not viewed`.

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

2. **Send each batch in `plan.json` order**, unchanged, to `plan.json` `presentationId`. Pass `writeControl` `{ "requiredRevisionId": "<plan.json requiredRevisionId>" }` with the first batch only. If the first batch is rejected because the revision changed, someone edited the deck after you read it: read it again, rebuild, and show the change list again. A plan with no batches has nothing to send.
3. **If a later batch fails**, quote the error, read the deck again, and rebuild. An update compares the deck with `review.json`, so the rebuild lists only what is still left; show it to the TPM and send it. Never resend an old batch.
4. **Check every changed slide.** View the thumbnail of each slide named in `plan.json` `changes` (its `slide` number), as in step 6 above, plus the agenda when slides were added. If a slide is wrong, fix `review.json` and rebuild from a fresh read; do not patch elements by hand.
5. **Report** the link and one line per changed slide: `Slide N: thumbnail viewed` or `Slide N: not viewed`.
