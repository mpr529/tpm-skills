# Refresh Workflow — absorb new material and republish the skill

Run this when the user says "refresh the pillar review skill," "update the skill," "learn the new reviews," or accepts your offer after a freshness check finds new material. The goal: every new deck and transcript gets distilled into the references, the manifest records it, and the user gets an updated `.skill` file to save over the old one. Nothing persists unless the repackaged skill is saved, so always finish with packaging and presenting.

## 1. Set up a writable copy
The installed skill is read-only. Copy it, keeping the name unchanged:
```bash
cp -r <installed-skill-path>/ /tmp/pillar-review-expert/   # usually /mnt/skills/user/pillar-review-expert or similar
```
Edit only `/tmp/pillar-review-expert/`. Read `references/manifest.md` to get the snapshot date and the list of absorbed file IDs.

## 2. Discover candidates (cast a wide net, then dedupe against the manifest)
Load Drive tools (tool_search "google drive search files"). Use `excludeContentSnippets: true`, `pageSize: 100`, and paginate with `nextPageToken` until empty. Replace SNAPSHOT with the manifest's snapshot date in RFC 3339 (e.g. `2026-11-23T00:00:00Z`).

| # | Query | Catches |
|---|---|---|
| A | `'1bw-jLnkvjhmcYocpqzrEtK_UOv7qaB3W' in ancestors and modifiedTime > 'SNAPSHOT'` | New/edited decks, PDFs, new pillar subfolders |
| B | `title contains 'Pillar Review' and createdTime > 'SNAPSHOT'` | Gemini notes, recordings, decks stored outside the folder |
| C | `title contains 'Pillar Review' and modifiedTime > 'SNAPSHOT' and mimeType = 'application/vnd.google-apps.presentation'` | Edited decks outside the folder |
| D | `title contains 'Product Reviews' and title contains 'Notes by Gemini' and createdTime > 'SNAPSHOT'` | Product Review meetings (feed pillar reviews) |
| E | `fullText contains 'Pillar Review' and title contains 'Notes by Gemini' and createdTime > 'SNAPSHOT'` | Renamed meetings whose notes still mention the review |

Then:
- Resolve shortcuts: use `shortcutDetails.targetFileId` as the real ID.
- Drop anything whose ID is in the manifest **unless** its `modifiedTime` is later than its "Absorbed" date (edited deck → re-read; for Gemini notes, edits after the meeting are usually leads correcting notes, worth re-reading).
- Skip video files (`video/mp4`) — the transcript lives in the matching "Notes by Gemini" doc. If a recording has no Notes doc, list it as a gap.
- Skip PDF exports when the same deck's Slides file is available.
- Include Product Reviews (D) only if the manifest's "Known but not yet absorbed" says the user wants them or the user asks; otherwise list them as available.

Show the user a short count by type and pillar before reading ("6 new transcripts, 4 decks, 2 edited decks"). If it's a large batch (>15 files), proceed in pillar-sized chunks so context doesn't overflow — write each pillar's updates to disk before reading the next.

## 3. Read and distill each file
Read with `read_file_content` (`includeComments: true` for Slides/Docs decks — comment threads often hold real decisions or pushback). For Gemini notes, the Summary, Decisions, Next steps, and Details sections usually suffice; go into the transcript for exact quotes, who pushed on what, and anything Gemini's summary glossed. Write to disk immediately after each file so nothing is lost.

**New meeting → new file** `references/meetings/YYYY-MM-DD-<pillar-slug>.md`, matching existing files:
- Header: title, date, length, Notes link, Recording link, attendees (who ran it, who was absent).
- `## Discussion` — topic bullets with numbers, dates, TPMO keys, who said what, and short quotes only when wording matters. Mark **Decision:** explicitly and distinguish decided / proposed / deferred / disagreed.
- `## Actions` — owner — action — due.
Pillar slugs: financial-reporting, sustainability, ai-automation, data-foundation, reports-productivity, frameworks, platform-operations, pt-operations, information-security. A new pillar gets a new slug and a new pillar file.

**New/edited deck → update `references/pillars/<pillar>.md`**:
- Add a `## Review: <date> — "<deck title>"` section at the right place (newest reviews after older ones within the file) with source link and editor, milestones, key topics (where we are / options / ask), resource requests, product reviews, demo candidates, actions, L1/L2 changes, allocation.
- Update the header block (pillar leads, cadence) if it changed.
- Don't duplicate L1/L2 lists that haven't changed — write "L1/L2 unchanged from <date> except: …".
- For an edited deck already absorbed, revise its existing section rather than adding a second one.

**Product Review notes** (if included) → `references/product-reviews/YYYY-MM-DD-<pillar-slug>.md`, briefer: each capability, gate sought, decision, conditions.

## 4. Reconcile the cross-cutting files
- `cross-pillar-themes.md`: update each theme with new status; mark threads **Resolved (date)** when closed rather than deleting; add new themes when the same issue shows up in 2+ pillars or a leader flags it as company-level. Update the "as of" date in the title.
- **Action tracking:** for each pillar, compare the new review's "last review's actions" and transcript against prior actions. Note in the pillar file which prior actions were closed, carried over, or silently dropped (dropped = not mentioned again — flag it; this is what the user cares about).
- `people.md`: add new names/roles; update changed ownership.
- `process.md`: update the first-round table (dates, who ran it), template changes, and any new process norms leadership states.
- If a source contradicts the snapshot (dates, status), prefer the newer source and note the change ("GA moved Dec 7 → Jan 15 per Dec 2 review").

## 5. Update the manifest and SKILL.md
- Append a row for every file absorbed (ID, title, modified, absorbed date, written to). Record skipped items and why (export, no notes, out of scope) so they aren't re-evaluated.
- Set **Snapshot date** to today; increment **Refresh count**.
- Move absorbed items out of "Known but not yet absorbed"; add newly discovered out-of-scope items there.
- In `SKILL.md`, update the snapshot date in the "Knowledge base" heading and the "Meetings covered" line.

## 6. Keep the skill lean
If a pillar file passes ~400 lines, compress reviews older than ~6 weeks into a "## Earlier reviews (summary)" section of a few bullets each (decisions, asks, outcomes), keeping links so detail can be re-fetched. Never compress the most recent two reviews per pillar. Meeting files stay as-is (they're one per meeting and only read on demand).

## 7. Validate, package, deliver
```bash
cd /mnt/skills/examples/skill-creator
python -m scripts.quick_validate /tmp/pillar-review-expert
python -m scripts.package_skill /tmp/pillar-review-expert /mnt/user-data/outputs
```
Present `/mnt/user-data/outputs/pillar-review-expert.skill` with `present_files`. Then give a brief changelog: what was absorbed (by pillar), the 3–5 most important new developments (new decisions, things now at risk, actions dropped), any gaps (recordings without notes, files you couldn't access), and remind the user the update isn't live until they click **Save skill** on the card.
