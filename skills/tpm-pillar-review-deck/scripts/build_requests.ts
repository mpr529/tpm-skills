#!/usr/bin/env node
import { mkdirSync, readFileSync } from 'node:fs';

import { buildDeck } from './build_new.ts';
import { buildUpdate, type UpdateDeck } from './build_update.ts';
import { errorLines, type NewDeck } from './deck_plans.ts';
import { USAGE } from './review_schema.ts';
import { resolveOutDir, writeOutputFile } from './slides_api.ts';
import { errorMessage } from './text_utils.ts';

interface BatchFile {
  file: string;
  label: string;
  pages: string[];
  requests: number;
}
type NewPlan = Omit<NewDeck, 'batches'> & { batches: BatchFile[] };
type UpdatePlan = Omit<UpdateDeck, 'batches'> & { batches: BatchFile[] };

function writeOutput(deck: NewDeck | UpdateDeck, outDir: string): NewPlan | UpdatePlan {
  const root = resolveOutDir(outDir);
  mkdirSync(root, { recursive: true });
  const files = deck.batches.map((b, i) => {
    const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
    writeOutputFile({ root, name: file, body: JSON.stringify(b.requests) });
    return { file, label: b.label, pages: b.pages, requests: b.requests.length };
  });
  const plan: NewPlan | UpdatePlan =
    'mode' in deck
      ? {
          mode: 'update',
          title: deck.title,
          presentationId: deck.presentationId,
          requiredRevisionId: deck.requiredRevisionId,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          changes: deck.changes,
          kept: deck.kept,
          skipped: deck.skipped,
          unusedKeep: deck.unusedKeep,
          batches: files,
        }
      : {
          title: deck.title,
          templatePages: deck.templatePages,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          preRead: deck.preRead,
          followUp: deck.followUp,
          batches: files,
        };
  writeOutputFile({ root, name: 'plan.json', body: `${JSON.stringify(plan, null, 2)}\n` });
  return plan;
}

const KEEP_REF = /^[a-z0-9_]+(:\d+(:\d+)?|:widths|:[a-z]+)?$/;

function splitList(value: unknown, flag: string): string[] {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${flag} needs a value`);
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

interface Args {
  keep: string[];
  only: string[] | null;
  data?: string;
  outDir?: string;
  deck?: string;
  help?: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { keep: [], only: null };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--data':
        args.data = argv[++i];
        break;
      case '--out-dir':
        args.outDir = argv[++i];
        break;
      case '--deck':
        args.deck = argv[++i];
        break;
      case '--keep':
        args.keep.push(...splitList(argv[++i], '--keep'));
        break;
      case '--only':
        args.only = [...(args.only || []), ...splitList(argv[++i], '--only')];
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new Error(`unknown argument: ${argv[i]}`);
    }
  }
  const bad = args.keep.filter((ref) => !KEEP_REF.test(ref));
  if (bad.length) throw new Error(`--keep: not a ref from plan.json changes: ${bad.join(', ')}`);
  if (!args.deck && (args.keep.length || args.only)) {
    throw new Error('--keep and --only need --deck');
  }
  return args;
}

export function main(argv: readonly string[]): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`build_requests: ${errorMessage(err)}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (!args.data || !args.outDir) {
    console.error(USAGE);
    return 2;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(args.data, 'utf8'));
  } catch (err) {
    console.error(`build_requests: cannot read ${args.data}: ${errorMessage(err)}`);
    return 1;
  }
  let snapshot: unknown;
  if (args.deck) {
    try {
      snapshot = JSON.parse(readFileSync(args.deck, 'utf8'));
    } catch (err) {
      console.error(`build_requests: cannot read ${args.deck}: ${errorMessage(err)}`);
      return 1;
    }
  }
  let deck: NewDeck | UpdateDeck;
  try {
    deck = snapshot
      ? buildUpdate({ input: data, snapshot, options: { keep: args.keep, only: args.only } })
      : buildDeck(data);
  } catch (err) {
    for (const line of errorLines(err)) console.error(`build_requests: ${line}`);
    return 1;
  }
  let plan: NewPlan | UpdatePlan;
  try {
    plan = writeOutput(deck, args.outDir);
  } catch (err) {
    console.error(`build_requests: ${errorMessage(err)}`);
    return 1;
  }
  if ('mode' in plan) {
    process.stdout.write(
      `${plan.title}: ${plan.changes.length} changes, ${plan.kept.length} kept, ${plan.skipped.length} skipped, ${plan.batches.length} batches in ${args.outDir}\n`
    );
    for (const ref of plan.unusedKeep) {
      process.stdout.write(`build_requests: --keep ${ref} matched nothing that differs\n`);
    }
    return 0;
  }
  process.stdout.write(
    `${plan.title}: ${plan.slides.length} slides, ${plan.batches.length} batches in ${args.outDir}\n`
  );
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
