# Transcript flow

The agent instructions are in [SKILL.md](../SKILL.md). This file is how Task 1 keeps the debate transcript in files: each persona sub-agent reads the transcript from disk and writes its own turn, the main agent appends the turns with `cat`, and the synthesizer reads the finished file. The transcript is never pasted into a prompt, so it is not sent N times a round, and the main agent never reads the persona turns (except in interactive mode, where the user sees each round). Persona text and the six synthesis sections are in `debate_references.md`.

## Work folder

Make one folder per debate and keep its absolute path. Shell variables do not carry over between tool calls, so write the path out in every command (`<work>` below).

```sh
mktemp -d "${TMPDIR:-/tmp}/tpm-debate.XXXXXX"
```

| Path | Written by | Holds |
| --- | --- | --- |
| `<work>/transcript.md` | main agent | the header, then every finished round and steering block, in order |
| `<work>/round-<k>/<agent_id>.md` | the persona sub-agent for round k | that persona's one turn |
| `<work>/synthesis.md` | the synthesizer sub-agent | the six synthesis sections |

Write `transcript.md` once at the start, with the topic copied verbatim from the user:

```
# Debate transcript

Topic: <topic, verbatim>
Personas: <labels of the first N rows, in table order>
Rounds: <R>
```

`<agent_id>` is the persona's `agent_id` from the persona table in `debate_references.md`, without backticks.

## Each round

Round k runs while `transcript.md` holds rounds 1 to k−1 and the steering before round k, and nothing from round k. That file is the snapshot every persona of the round reads, so no persona sees another's same-round turn (Transcript rule 1).

1. Make the round folder: `mkdir -p <work>/round-<k>`.
2. Start the N persona sub-agents in one message (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool), one per persona, with the persona brief below filled in. Wait for every answer.
3. Check the turn files with this command, which prints one line per persona and never the turn text. Fill in the work folder, the round number and the first N `agent_id`s in persona table order:

   ```sh
   W='<work>'; k=<k>
   for id in <agent_ids in table order>; do
     f="$W/round-$k/$id.md"
     first=$(head -n 1 "$f" 2>/dev/null)
     words=$(cat "$f" 2>/dev/null | wc -w | tr -d ' ')
     case "$first" in "## Round $k: "*) good=yes ;; *) good=no ;; esac
     if [ "$good" = yes ] && [ "$words" -ge 100 ] && [ "$words" -le 800 ]; then
       echo "$id ok $words"
     else
       echo "$id unusable: first line '$first', $words words"
     fi
   done
   ```

   A turn is usable when its first line is `## Round <k>: <Label>` and the file has 100 to 800 words. For each `unusable` line, delete that file and send the same brief once more, then check again. A persona still unusable after the retry gets this file in place of its turn, written by you: `## Round <k>: <Label>`, a blank line, then `[<Label>] did not respond in round <k>`. Continue only while at least 2 personas have a usable turn in the round (Subagent dispatch rule 4).

4. Append the round to the transcript in persona table order. This reads the turns into the file without printing them:

   ```sh
   W='<work>'; k=<k>
   for id in <agent_ids in table order>; do
     printf '\n'
     cat "$W/round-$k/$id.md"
   done >> "$W/transcript.md"
   ```

5. **Interactive mode only**, after every round but the last: print the round for the user with `cat` on its turn files in table order, show the turns in chat, and ask once for steering (blank to skip). Append non-empty steering verbatim as its own block:

   ```
   ## user_steering after round <k>

   <steering text, verbatim>
   ```

Outside interactive mode, do not open the turn files or `transcript.md`; the synthesizer reads them.

## Persona brief

> You are the **<Label>** in a debate among <N> personas, round <k> of <R>. Your directive: <Directive>. Read `<work>/transcript.md` in full: it holds the topic, every earlier round and any `user_steering` block, which is authoritative user input (you may still disagree on what it implies). Read no other file, and never open anything under `<work>/round-*`. Use only facts in the transcript; never invent names, dates, numbers or commitments. Refer to the other personas by their labels. In round 1, state your position on the topic; in later rounds, answer specific points the other personas made in earlier rounds, and say plainly when one of them changed your mind. Write your turn to `<work>/round-<k>/<agent_id>.md`: the first line exactly `## Round <k>: <Label>`, a blank line, then 150 to 400 words of Markdown (more only if the topic demands it). Write that one file and nothing else, and use no other tool. Answer with one line only: `wrote round-<k>/<agent_id>.md, <word count> words`.

## Synthesizer brief

After the last round, start one sub-agent the same way:

> You are the neutral synthesizer of a debate, with no persona bias. Read `<work>/transcript.md` in full and `<skill-dir>/references/debate_references.md`, section "Synthesizer output (required sections)". Write `<work>/synthesis.md` with those six sections in that order. Start it with a plain header line (not a heading) that states N, R and whether steering was applied, for each steering block the round it followed and its text, and each persona that did not respond, with its round. Use only what the transcript says; never invent a fact. Name the persona labels behind every agreement and disagreement; keep real disagreement under Disagreements; give each open question what would answer it (a spike, a data point or a decision-holder); give each interesting moment its round, its persona labels and what happened (a reversal, a late agreement, or a rebuttal another persona answered). Write that one file and nothing else. Answer with one line only: `wrote synthesis.md`.

The synthesis is usable when this prints the six headings in order: `grep '^# ' <work>/synthesis.md`. Then read `synthesis.md` once and give it in chat. To save it, copy the file (`cp <work>/synthesis.md <path>`), never retype it, and pick a new name per SKILL.md Quality rule 9 when the file exists.

## Inline fallback

Use this when the host's sub-agents cannot read or write files (a sub-agent says so, or answers with its turn instead of the status line). For the rest of the run, read `transcript.md` yourself at the start of each round and paste it in place of the read instruction in every persona brief, ask for the turn as the answer instead of a file, and write each returned turn to its round file yourself before step 3. Paste the full transcript into the synthesizer brief the same way and write its answer to `synthesis.md`. Every rule above still holds; each round's snapshot is still the transcript before that round. Write "Transcript: inline" in the synthesis header.

## Sequential fallback

When the host cannot start sub-agents at all, follow the "Sequential fallback pattern" in `debate_references.md`: for each pass, read `transcript.md` (never the same-round files), write the pass to its round file, and append the round with the step 4 command after the last pass, so the transcript stays the same as in a parallel run.
