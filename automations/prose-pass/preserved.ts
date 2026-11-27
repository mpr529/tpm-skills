#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const repoRoot = join(import.meta.dirname, '..', '..');

export const SCOPE_RE =
  /^(?:README\.md|AGENTS\.md|REVIEW\.md|CONTRIBUTING\.md|skills\/[a-z0-9-]+\/process-reference\.md|templates\/skill\/process-reference\.md)$/;
const BASE_RE = /^[A-Za-z0-9][\w./-]*$/;

const GUARD_WORDS = [
  'not',
  'never',
  'no',
  'none',
  'nothing',
  'only',
  'must',
  'always',
  'cannot',
  'without',
  'unless',
  'except',
  'every',
  'all',
  'each',
];

const USAGE = 'usage: node automations/prose-pass/preserved.ts --base <ref> <path> [<path>...]';

function stripReleaseLines(lines: string[]): string[] {
  const out: string[] = [];
  let inFrontmatter = lines[0] === '---';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (inFrontmatter && i > 0 && line === '---') {
      inFrontmatter = false;
      out.push(line);
      continue;
    }
    if (inFrontmatter && /^(?:version|updated):/.test(line)) continue;
    if (/^\*\*Version:\*\* /.test(line)) continue;
    out.push(line);
  }
  return out;
}

function splitChangelog(lines: string[]): { body: string[]; changelog: string[] } {
  const start = lines.findIndex((line) => /^## Changelog\b/.test(line));
  if (start === -1) return { body: lines, changelog: [] };
  let end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  if (end === -1) end = lines.length;
  return {
    body: [...lines.slice(0, start), ...lines.slice(end)],
    changelog: lines.slice(start, end).filter((line) => line.trim() !== ''),
  };
}

function frontmatter(lines: string[]): string[] {
  if (lines[0] !== '---') return [];
  const end = lines.indexOf('---', 1);
  return end === -1 ? [] : lines.slice(0, end + 1);
}

function fencedBlocks(lines: string[]): { blocks: string[]; prose: string[] } {
  const blocks: string[] = [];
  const prose: string[] = [];
  let fence: string | null = null;
  let current: string[] = [];
  for (const line of lines) {
    const opener = line.match(/^\s*(```|~~~)/);
    if (fence) {
      current.push(line);
      if (opener && opener[1] === fence) {
        blocks.push(current.join('\n'));
        fence = null;
        current = [];
      }
    } else if (opener) {
      fence = opener[1] ?? null;
      current = [line];
    } else {
      prose.push(line);
    }
  }
  if (fence) blocks.push(current.join('\n'));
  return { blocks, prose };
}

function markerRegions(lines: string[]): string[] {
  const regions: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (/<!-- shared-block:[\w-]+ -->/.test(line)) current = [];
    if (current) current.push(line);
    if (/<!-- \/shared-block:[\w-]+ -->/.test(line) && current) {
      regions.push(current.join('\n'));
      current = null;
    }
  }
  return regions;
}

function counts(items: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) map.set(item, (map.get(item) ?? 0) + 1);
  return map;
}

function sameCounts(a: string[], b: string[]): boolean {
  const left = counts(a);
  const right = counts(b);
  if (left.size !== right.size) return false;
  for (const [key, value] of left) if (right.get(key) !== value) return false;
  return true;
}

function diffCounts(a: string[], b: string[]): string[] {
  const left = counts(a);
  const right = counts(b);
  const keys = new Set([...left.keys(), ...right.keys()]);
  return [...keys]
    .filter((key) => (left.get(key) ?? 0) !== (right.get(key) ?? 0))
    .map((key) => `${key} (${left.get(key) ?? 0} -> ${right.get(key) ?? 0})`);
}

interface Facts {
  frontmatter: string;
  headings: string[];
  blocks: string[];
  tableShape: number[];
  codeSpans: string[];
  links: string[];
  urls: string[];
  numbers: string[];
  guards: string[];
  markers: string[];
  changelog: string[];
}

type CountedFact = 'codeSpans' | 'links' | 'urls' | 'numbers' | 'guards' | 'markers';

function facts(text: string): Facts {
  const lines = stripReleaseLines(text.replace(/\r\n/g, '\n').split('\n'));
  const { body, changelog } = splitChangelog(lines);
  const { blocks, prose } = fencedBlocks(body);
  const proseText = prose.join('\n');
  const codeSpans = [...proseText.matchAll(/`[^`\n]+`/g)].map((m) => m[0]);
  const withoutCode = proseText.replace(/`[^`\n]+`/g, ' ');
  const linkTargets = [...withoutCode.matchAll(/\]\(([^)\s]+)/g)].map((m) => m[1] ?? '');
  const refDefs = [...withoutCode.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/gm)].map((m) => m[1] ?? '');
  const urls = [...withoutCode.matchAll(/https?:\/\/[^\s)>\]`|]+/g)].map((m) => m[0]);
  const plain = withoutCode.replace(/\]\([^)\s]+\)/g, ']').replace(/https?:\/\/[^\s)>\]`|]+/g, ' ');
  const numbers = [...plain.matchAll(/\d+(?:[.,:/-]\d+)*/g)].map((m) => m[0]);
  const words =
    plain
      .toLowerCase()
      .replace(/n['’]t\b/g, ' not')
      .match(/[a-z]+/g) ?? [];
  const guards = words.filter((word) => GUARD_WORDS.includes(word));
  return {
    frontmatter: frontmatter(lines).join('\n'),
    headings: prose.filter((line) => /^#{1,6} /.test(line)),
    blocks,
    tableShape: prose.filter((line) => /^\s*\|/.test(line)).map((line) => line.split('|').length),
    codeSpans,
    links: [...linkTargets, ...refDefs],
    urls,
    numbers,
    guards,
    markers: [...markerRegions(body), ...prose.filter((line) => line.includes('hygiene-ignore:'))],
    changelog,
  };
}

export function compare(oldText: string, newText: string): string[] {
  const before = facts(oldText);
  const after = facts(newText);
  const problems: string[] = [];
  if (before.frontmatter !== after.frontmatter) problems.push('frontmatter changed');
  if (before.headings.join('\n') !== after.headings.join('\n')) {
    problems.push('headings changed (they are link anchors)');
  }
  if (before.blocks.join('\n\u0000') !== after.blocks.join('\n\u0000')) {
    problems.push('a fenced code block changed');
  }
  if (before.tableShape.join(',') !== after.tableShape.join(',')) {
    problems.push('a table gained or lost a row or column');
  }
  const counted: [CountedFact, string][] = [
    ['codeSpans', 'inline code'],
    ['links', 'link targets'],
    ['urls', 'URLs'],
    ['numbers', 'numbers'],
    ['guards', 'guard words (negations, quantifiers, must/only)'],
    ['markers', 'tool-read markers'],
  ];
  for (const [name, label] of counted) {
    if (!sameCounts(before[name], after[name])) {
      problems.push(`${label} changed: ${diffCounts(before[name], after[name]).join(', ')}`);
    }
  }
  const missing = before.changelog.filter((line) => !after.changelog.includes(line));
  if (missing.length > 0) problems.push(`changelog lines changed or removed: ${missing.length}`);
  return problems;
}

function main(argv: string[]): number {
  const args = argv.filter((arg) => arg !== '--');
  const at = args.indexOf('--base');
  if (at === -1 || !args[at + 1]) {
    console.error(USAGE);
    return 2;
  }
  const base = args[at + 1] ?? '';
  const paths = args.filter((_, i) => i !== at && i !== at + 1);
  if (!BASE_RE.test(base) || paths.length === 0) {
    console.error(USAGE);
    return 2;
  }
  let failed = false;
  for (const path of paths) {
    if (!SCOPE_RE.test(path)) {
      console.error(`preserved: ${path} is not a prose-pass file`);
      return 2;
    }
    const shown = spawnSync('git', ['show', `${base}:${path}`], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    const full = join(repoRoot, path);
    if (shown.status !== 0 || !existsSync(full)) {
      console.log(JSON.stringify({ path, ok: false, problems: ['file is new or missing'] }));
      failed = true;
      continue;
    }
    const problems = compare(shown.stdout, readFileSync(full, 'utf8'));
    console.log(JSON.stringify({ path, ok: problems.length === 0, problems }));
    if (problems.length > 0) failed = true;
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
