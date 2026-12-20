#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorText } from './cli.ts';
import { compactRequests } from './compact_requests.ts';
import { deckContext } from './deck_context.ts';
import { mergeInputs, normalizeBase, speakerNotes } from './merge_inputs.ts';
import { type ReviewData, USAGE } from './review_model.ts';
import { type Deck } from './slides_api.ts';
import { attentionSlides, restSlides, acrossSlide, shortNameWarnings } from './slides_health.ts';
import { howToUseSlide, overviewSlide } from './slides_intro.ts';
import { headsUpSlide, asksSlide } from './slides_risks.ts';
import {
  leadsWordsSlide,
  lastFocusSlide,
  nextTwoWeeksSlide,
  comingUpSlide,
} from './slides_voice.ts';
import { assertReviewData } from './validate.ts';

export function buildDeck(data: ReviewData): {
  deck: Deck;
  title: string;
  slideTitles: string[];
  warnings: string[];
} {
  const ctx = deckContext(data);
  howToUseSlide(ctx);
  overviewSlide(ctx);
  attentionSlides(ctx);
  restSlides(ctx);
  acrossSlide(ctx);
  headsUpSlide(ctx);
  asksSlide(ctx);
  leadsWordsSlide(ctx);
  lastFocusSlide(ctx);
  nextTwoWeeksSlide(ctx);
  comingUpSlide(ctx);
  shortNameWarnings(ctx);
  const { deck, deckTitle, slideTitles, warnings } = ctx;
  return { deck, title: deckTitle, slideTitles, warnings };
}

// Batches can be sent in any order (for example by several sub-agents at once), and Slides adds
// each new slide at the end. order.json then puts the slides in plan order: moving the slide for
// position i to index i, one at a time, is valid whatever order they arrived in.
const ORDER_FILE = 'order.json';

export function orderRequests(
  slideIds: string[]
): { updateSlidesPosition: { slideObjectIds: string[]; insertionIndex: number } }[] {
  return slideIds.map((id, i) => ({
    updateSlidesPosition: { slideObjectIds: [id], insertionIndex: i },
  }));
}

interface Args {
  extract?: string;
  authored?: string;
  outDir?: string;
  headsUp?: string;
  asks?: string;
  help?: boolean;
}

const VALUE_FLAGS: Record<string, 'extract' | 'authored' | 'outDir' | 'headsUp' | 'asks'> = {
  '--extract': 'extract',
  '--authored': 'authored',
  '--out-dir': 'outDir',
  '--heads-up': 'headsUp',
  '--asks': 'asks',
};

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const field = VALUE_FLAGS[arg];
    if (field) out[field] = argv[++i];
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`slides_requests: unknown argument ${arg}\n${USAGE}`);
  }
  return out;
}

function readJson(file: string): unknown {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return parsed;
  } catch (e) {
    console.error(`slides_requests: cannot read ${file}: ${errorText(e)}`);
    process.exit(2);
  }
}

function exitWithErrors(errors: string[]): never {
  console.error(errors.join('\n'));
  process.exit(1);
}

function main(): void {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(errorText(e));
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return;
  }
  if (!args.extract || !args.authored || !args.outDir) {
    console.error(USAGE);
    process.exit(2);
  }
  const data = mergeInputs({
    extract: readJson(args.extract),
    authored: readJson(args.authored),
    headsUp: args.headsUp ? readJson(args.headsUp) : null,
  });
  if (!data['jira_base_url']) data['jira_base_url'] = normalizeBase(process.env['JIRA_BASE_URL']);
  if (args.asks) data['asks'] = readJson(args.asks);
  assertReviewData(data, exitWithErrors);
  const { deck, title, slideTitles, warnings } = buildDeck(data);
  const { errors: layoutErrors, warnings: layoutWarnings } = deck.lint();
  if (layoutErrors.length) {
    console.error(layoutErrors.map((e) => `slides_requests: ${e}`).join('\n'));
    process.exit(1);
  }
  deck.slides.forEach((slide) => {
    slide.requests = compactRequests(slide.requests);
  });
  const plan = deck.writeBatches(args.outDir, { title, extra: { order: ORDER_FILE } });
  writeFileSync(
    join(args.outDir, ORDER_FILE),
    `${JSON.stringify(orderRequests(deck.slides.map((slide) => slide.id)))}\n`
  );
  writeFileSync(
    join(args.outDir, 'speaker-notes.json'),
    `${JSON.stringify({ slide: 'review01', text: speakerNotes(data.initiative.key) }, null, 2)}\n`
  );
  slideTitles.forEach((t, i) => process.stdout.write(`slide ${i + 1}: ${t}\n`));
  warnings.forEach((w) => process.stdout.write(w + '\n'));
  layoutWarnings.forEach((w) => process.stdout.write(`slides_requests: warning: ${w}\n`));
  process.stdout.write(`wrote ${plan.slideCount} batches and plan.json to ${args.outDir}\n`);
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
