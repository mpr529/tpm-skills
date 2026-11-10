# Google Slides flow

How the batch files from [`scripts/build_requests.js`](../scripts/build_requests.js) become the review deck. The script writes the requests; you copy the template, send the batches, and check the slides.

**Tools.** Google Drive MCP `copy_file` and the Drive search tool. Google Slides MCP `read_presentation`, `read_slide_page`, `read_slide_page_thumbnail`, `update_presentation`. Match a tool by the name after the last `__`; the prefix depends on the host. If the Workiva AI Marketplace `google-slides-mcp` skill is installed, read it before the first write.

1. **Copy the template.** `copy_file` with `fileId` = the template id ([template_contract.md](template_contract.md)), `title` = the approved title, and `parentId` = the previous deck's folder when there is one (else omit it for My Drive). Keep the returned `id` as the `presentationId`. Edit only this copy. Do not write to the template or the previous deck, trash any file, or share anything.
2. **Check the copy.** `read_presentation` with `fields` `["slides.objectId"]`. The ids must equal `plan.json` `templatePages`, in order. If they differ, the template has changed: stop and tell the user. Do not send a batch.
3. **Write a checklist** such as `/tmp/<presentationId>-check.md`, one line per `plan.json` slide. Tick a line only after viewing that slide's latest thumbnail.
4. **Send each batch in `plan.json` order.** One `update_presentation` call per `batch-NN.json`, with the file's array as `requests`. Send them yourself in this chat, unchanged: do not edit, merge, reorder, or hand-write requests.
   - A failed batch applies nothing. Quote the error, fix `review.json`, rebuild into a new folder, copy the template again under the same title with ` (retry)`, and start over. Row and text inserts are not idempotent, so never resend a batch to a deck that already took part of the run.
   - If you did not see a batch's result, `read_slide_page` one of its pages first. If the batch's text is there, do not send it again.
5. **Check every slide.** `read_slide_page_thumbnail` with `thumbnailProperties.thumbnailSize` `MEDIUM`, download the `contentUrl` with curl right away (it expires in about 30 minutes), and open the PNG. Look for text that spills or is cut off, leftover `{{TOKENS}}` or template placeholders such as `[L2 capability]`, rows out of order, and wrong colors. If a slide is wrong, fix `review.json` and rebuild from step 1; do not patch elements by hand.
6. **Never** read OAuth tokens, the Keychain, `state.vscdb`, or `~/.google_workspace_mcp`, or call Google's REST API yourself. The thumbnail download is the only curl.
7. **Report** the link `https://docs.google.com/presentation/d/<presentationId>/edit` and one line per slide: `Slide N: thumbnail viewed` (with what you fixed, if anything) or `Slide N: not viewed`.
