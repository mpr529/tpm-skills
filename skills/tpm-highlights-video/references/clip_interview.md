# Clip interview

Companion to [`SKILL.md`](../SKILL.md#step-2--interview). Follow this when collecting clips in Step 2.

Offer a folder **or** one file at a time:

> "Point me at a folder of recordings, or give me the files one by one."

If they name a folder:

```
python3 <path-to-this-skill>/scripts/assemble.py --list-clips <folder>
```

That prints one absolute path per video in that folder (not nested subfolders), sorted by name. Confirm the list and the order with them. Then walk **each listed file** for creator and about — bulk import is the files, not the credits.

For each clip collect:

1. the local file path (`.mp4`, `.mov`, `.m4v`, `.webm`, `.mkv`)
2. **who created it**
3. **what it is about**
4. **its title-card pill label** — only when the `about` line is over 30 characters
5. optionally, a trim — where to start and stop, in seconds (`in`, `out`)

> "`onboarding.mov` — who created this clip, and what does it show? Should it play whole, or start and stop somewhere?"

The title card lists every clip as a numbered pill, and a pill holds **30 characters**. An `about` line of 30 characters or fewer is its own pill. For a longer one, ask for a short label before moving on, with a suggestion they can accept or change:

> "On the title card this clip gets a pill that fits 30 characters. 'Row labels column configuration in Data Transformation' is 54. Would 'Row labels column config' work, or what should it say?"

Rules for the interview:

- Do not proceed to the next clip until you have a named creator and an `about` line.
- Reject `"the team"`, `"us"`, or `"unknown"` as a creator. Ask for a person's name.
- Reject `"the new feature"` as an `about` line. Ask what the viewer will see.
- Suggest eight to twelve words for `about`; it becomes on-screen text and shrinks to fit its box.
- Confirm the clip order, and read back every pill label, before writing the manifest.
