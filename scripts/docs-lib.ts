/**
 * Markdown and package.json helpers for the doc guard tests (`docs-drift.test.ts`,
 * `bugbot.test.ts`, `review-guide.test.ts`).
 *
 * Regex only, no Markdown parser: the checks read headings, links, `pnpm run` commands and pipe
 * tables, and Oxfmt keeps those shapes predictable.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isRecord, readJsonFile, valueAt } from './json-file.ts';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/** Blank out fenced code blocks, keeping line numbers stable. */
function stripFencedCode(markdown: string): string {
  return markdown.replace(/^( {0,3})(```|~~~)[^\n]*\n[\s\S]*?^\1\2[^\n]*$/gm, (block: string) =>
    block.replace(/[^\n]/g, '')
  );
}

/** Ignore marker for one line: `<!-- docs-drift-ignore: reason -->`. A bare marker does not count. */
export function lineIgnored(line: string): boolean {
  return /<!--\s*docs-drift-ignore:\s*\S[^>]*-->/.test(line);
}

/**
 * Body of the first heading named `heading` (any level), up to the next heading at that level
 * or above. Returns '' when the heading is absent.
 */
export function markdownSection(markdown: string, heading: string): string {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.match(HEADING)?.[2] === heading);
  if (start === -1) return '';
  const level = lines[start]?.match(HEADING)?.[1]?.length ?? 0;
  const end = lines.findIndex((line, index) => {
    const depth = line.match(/^(#{1,6})\s/)?.[1]?.length;
    return index > start && depth !== undefined && depth <= level;
  });
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n');
}

/**
 * Rows of the first pipe table in `markdown`, keyed by the header cells. The `---` divider row
 * is dropped; cells are trimmed and keep their inline Markdown.
 */
export function parsePipeTable(markdown: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  for (const line of markdown.split('\n')) {
    if (!/^\s*\|/.test(line)) {
      if (rows.length) break;
      continue;
    }
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
    rows.push(cells);
  }
  const [header = [], ...body] = rows;
  return body.map((cells) =>
    Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']))
  );
}

/**
 * Relative link targets (Markdown `](target)` and HTML `href="target"`) outside fenced and
 * inline code, on lines without a `docs-drift-ignore` marker. Targets with a URL scheme are
 * dropped; same-page `#anchor` links are kept.
 */
export function extractLinks(markdown: string): string[] {
  const links: string[] = [];
  for (const line of stripFencedCode(markdown).split('\n')) {
    if (lineIgnored(line)) continue;
    const withoutCode = line.replace(/`[^`]*`/g, '');
    for (const pattern of [/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, /\bhref="([^"]+)"/g]) {
      for (const [, target = ''] of withoutCode.matchAll(pattern)) {
        if (!/^[a-z][a-z0-9+.-]*:/i.test(target)) links.push(target);
      }
    }
  }
  return links;
}

/**
 * GitHub's heading anchor: lower-case, drop punctuation except `-` and `_`, spaces to `-`.
 * Inline code, emphasis, HTML and link syntax are reduced to their text.
 */
export function githubSlug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Anchor slugs for every heading outside fenced code, with GitHub's `-1` suffix for repeats. */
export function headingSlugs(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const slugs = new Set<string>();
  for (const line of stripFencedCode(markdown).split('\n')) {
    const text = line.match(HEADING)?.[2];
    if (text === undefined) continue;
    const base = githubSlug(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }
  for (const [, name = ''] of markdown.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) slugs.add(name);
  return slugs;
}

/**
 * Script names in `pnpm run <script>` commands, fenced code included (command blocks are where
 * renames bite), on lines without a `docs-drift-ignore` marker.
 */
export function pnpmRunRefs(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => !lineIgnored(line))
    .flatMap((line) =>
      [...line.matchAll(/\bpnpm\s+run\s+([a-z](?:[\w:.-]*\w)?)/g)].map(([, script = '']) => script)
    );
}

/** Script names a `package.json` declares (the repo root's by default). */
export function packageScripts(
  packageJsonPath: string = join(repoRoot, 'package.json')
): Set<string> {
  const scripts = valueAt(readJsonFile(packageJsonPath), 'scripts');
  return new Set(isRecord(scripts) ? Object.keys(scripts) : []);
}
