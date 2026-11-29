#!/usr/bin/env node
/**
 * Picks the batch a Prose Pass run starts at, so each month resumes where the last merged run
 * stopped.
 *
 *   node automations/prose-pass/resume.ts --body /tmp/prose-pass-last-body.txt \
 *     --batches /tmp/prose-pass-batch- --rotation <n>
 *
 * It prints the start batch number on stdout and the reason on stderr, and always exits 0: when
 * the last pull request's body has no usable `Resume from:` line, it prints the rotation start.
 * The body is untrusted text. Only the one `Resume from:` line is read, and the file path in it
 * is only compared with the current batches, never run or opened.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

export type Resume = { kind: 'batch'; batch: number; file: string } | { kind: 'none' };

export interface Choice {
  start: number;
  reason: string;
}

const BATCH_LINE = /^Resume from: batch (\d{3}) \(([A-Za-z0-9._/-]+\.md)\)$/;
const NONE_LINE = 'Resume from: none (all batches covered)';

/** The single `Resume from:` line of a pull request body, or null when it is absent or unclear. */
export function parseResume(body: string): Resume | null {
  const lines = body
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.startsWith('Resume from:'));
  if (lines.length !== 1) return null;
  const [line = ''] = lines;
  if (line === NONE_LINE) return { kind: 'none' };
  const match = BATCH_LINE.exec(line);
  if (!match) return null;
  return { kind: 'batch', batch: Number(match[1]), file: match[2] ?? '' };
}

/**
 * `batches` holds each batch's files in order; `rotation` is the calendar start, used whenever
 * the last run cannot say where to resume. The file is matched first, because batches are
 * recomputed each run and their numbers can shift; the number is the last resort.
 */
export function chooseStart(resume: Resume | null, batches: string[][], rotation: number): Choice {
  const count = batches.length;
  const fallback = (why: string): Choice => ({
    start: Number.isInteger(rotation) && rotation >= 0 && rotation < count ? rotation : 0,
    reason: `${why}; using the calendar rotation`,
  });
  if (count === 0) return fallback('no batches');
  if (!resume) return fallback('no usable "Resume from:" line in the last merged pull request');
  if (resume.kind === 'none') return fallback('the last run covered every batch');
  const first = batches.findIndex((files) => files[0] === resume.file);
  if (first >= 0)
    return { start: first, reason: `resuming at batch ${first}, which starts with ${resume.file}` };
  const inside = batches.findIndex((files) => files.includes(resume.file));
  if (inside >= 0) return { start: inside, reason: `resuming in the batch holding ${resume.file}` };
  if (resume.batch < count) {
    return { start: resume.batch, reason: `${resume.file} left scope; resuming by batch number` };
  }
  return fallback(`${resume.file} left scope and batch ${resume.batch} no longer exists`);
}

function readBatches(prefix: string): string[][] {
  const dir = dirname(prefix);
  const stem = basename(prefix);
  return readdirSync(dir)
    .filter((name) => name.startsWith(stem) && /^\d{3}$/.test(name.slice(stem.length)))
    .sort((a, b) => Number(a.slice(stem.length)) - Number(b.slice(stem.length)))
    .map((name) =>
      readFileSync(`${dir}/${name}`, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    );
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const bodyFile = option(args, '--body');
  const prefix = option(args, '--batches');
  const rotation = Number(option(args, '--rotation'));
  if (!bodyFile || !prefix || option(args, '--rotation') === undefined) {
    console.error(
      'Usage: node automations/prose-pass/resume.ts --body <file> --batches <prefix> --rotation <n>'
    );
    process.exit(2);
  }
  const body = existsSync(bodyFile) ? readFileSync(bodyFile, 'utf8') : '';
  const choice = chooseStart(parseResume(body), readBatches(prefix), rotation);
  console.error(`prose-pass resume: ${choice.reason}`);
  console.log(choice.start);
}
