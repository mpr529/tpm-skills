#!/usr/bin/env node
/**
 * Check that the finished deck holds the plan's slides, in plan order, and nothing else.
 *
 *   check_order.ts --plan plan.json --deck order_read.json
 *
 * plan.json is the file slides_requests.ts wrote. order_read.json is one Google Slides MCP
 * `read_presentation` result for the deck with `fields` `["slides.objectId"]`, saved unchanged (a
 * `content` wrapper or MCP text blocks are fine), read after order.json was sent and the starting
 * slide deleted. Sub-agents send the batches in parallel and Slides adds each new slide at the
 * end, so this is the one check that order.json put every slide where the plan says.
 *
 * Prints `check_order: ok: ...`, or one line per problem: a plan slide missing from the deck, a
 * slide the plan does not have (such as a starting slide left behind), or a slide out of place.
 *
 * Exit codes: 0 the deck matches the plan, 2 bad input, 3 the deck differs.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/check_order.ts --plan <plan.json> --deck <read_presentation result>';
const EXIT_INPUT = 2;
const EXIT_DIFFERS = 3;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const isSlide = (v: unknown): v is { objectId: string } =>
  isDict(v) && typeof v['objectId'] === 'string';

class InputError extends Error {}

export interface PlanSlide {
  n: number;
  objectId: string;
}

export function planSlides(plan: unknown): PlanSlide[] {
  const slides = isDict(plan) ? plan['slides'] : null;
  if (!Array.isArray(slides)) throw new InputError('plan has no slides list');
  return slides.map((s, i) => {
    const n = isDict(s) ? s['n'] : null;
    if (!isSlide(s)) throw new InputError(`plan slide ${i + 1} has no objectId`);
    return { n: typeof n === 'number' ? n : i + 1, objectId: s.objectId };
  });
}

/** The deck's slide ids in deck order, from the saved result, a wrapper or MCP text blocks. */
export function deckSlideIds(value: unknown): string[] | null {
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s.startsWith('{') && !s.startsWith('[')) return null;
    try {
      return deckSlideIds(JSON.parse(s));
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = deckSlideIds(v);
      if (found) return found;
    }
    return null;
  }
  if (!isDict(value)) return null;
  const slides = value['slides'];
  if (Array.isArray(slides) && slides.every(isSlide)) return slides.map((s) => s.objectId);
  for (const v of Object.values(value)) {
    const found = deckSlideIds(v);
    if (found) return found;
  }
  return null;
}

export function compareOrder(plan: PlanSlide[], deck: string[]): string[] {
  const problems: string[] = [];
  const inDeck = new Set(deck);
  const inPlan = new Map(plan.map((s) => [s.objectId, s]));
  for (const s of plan) {
    if (!inDeck.has(s.objectId)) problems.push(`missing slide ${s.n} (${s.objectId})`);
  }
  deck.forEach((id, i) => {
    if (!inPlan.has(id)) problems.push(`extra slide ${id} at position ${i + 1} (not in plan.json)`);
  });
  const want = plan.filter((s) => inDeck.has(s.objectId));
  const got = deck.filter((id) => inPlan.has(id));
  got.forEach((id, i) => {
    const expected = want[i];
    const actual = inPlan.get(id);
    if (expected && actual && expected.objectId !== id) {
      problems.push(
        `slide ${actual.n} (${id}) is where slide ${expected.n} (${expected.objectId}) belongs`
      );
    }
  });
  return problems;
}

function readJson(path: string, what: string): unknown {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return parsed;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new InputError(`cannot read ${what} ${path}: ${reason}`);
  }
}

export function main(argv: string[]): number {
  let planFile = '';
  let deckFile = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--plan') planFile = argv[++i] ?? '';
    else if (argv[i] === '--deck') deckFile = argv[++i] ?? '';
    else if (argv[i] === '--help' || argv[i] === '-h') {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else {
      console.error(`check_order: unknown argument ${argv[i]}\n${USAGE}`);
      return EXIT_INPUT;
    }
  }
  if (!planFile || !deckFile) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  try {
    const plan = planSlides(readJson(planFile, 'plan'));
    const deck = deckSlideIds(readJson(deckFile, 'deck'));
    if (!deck) throw new InputError(`${deckFile} holds no slides list with objectIds`);
    const problems = compareOrder(plan, deck);
    if (problems.length) {
      problems.forEach((p) => process.stdout.write(`check_order: ${p}\n`));
      return EXIT_DIFFERS;
    }
    process.stdout.write(`check_order: ok: ${plan.length} slides in plan order, nothing else\n`);
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`check_order: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
