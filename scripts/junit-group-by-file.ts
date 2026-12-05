#!/usr/bin/env node
/**
 * node:test's junit reporter writes a test outside any describe() as a
 * <testcase> directly under <testsuites>. Skynet counts only cases inside a
 * <testsuite>, so this wraps those cases in one <testsuite> per test file.
 * Usage: node scripts/junit-group-by-file.ts <report.xml>...
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// Node escapes < but not > inside attribute values, so a tag ends at the
// first > outside quotes.
const ATTRS = String.raw`(?:\s+[^\s=/>]+(?:="[^"]*")?)*\s*`;
const TAG = new RegExp(String.raw`<(\/?)([A-Za-z][\w:-]*)${ATTRS}(\/?)>`, 'g');
const OPEN_TESTSUITES = new RegExp(String.raw`<testsuites${ATTRS}>`);
const OPEN_TESTCASE = new RegExp(String.raw`^<testcase${ATTRS}\/?>`);

function attribute(openTag: string, name: string): string | undefined {
  for (const [, key, value] of openTag.matchAll(/\s([^\s=/>]+)="([^"]*)"/g)) {
    if (key === name) return value;
  }
  return undefined;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\n': '&#10;',
};
const CHARACTERS = Object.fromEntries(Object.entries(ENTITIES).map(([c, e]) => [e, c]));

function unescapeXml(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|#10);/g, (entity) => CHARACTERS[entity] ?? entity);
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"\n]/g, (c) => ENTITIES[c] ?? c);
}

interface Child {
  xml: string;
  tag: string;
}

function topLevelChildren(body: string): { children: Child[]; rest: string } {
  const children: Child[] = [];
  let rest = '';
  let depth = 0;
  let start = 0;
  let tag = '';
  let last = 0;
  for (const match of body.matchAll(TAG)) {
    const closing = match[1] === '/';
    const selfClosing = match[3] === '/';
    if (depth === 0 && !closing) {
      rest += body.slice(last, match.index);
      start = match.index;
      tag = match[2] ?? '';
    }
    if (closing) depth -= 1;
    else if (!selfClosing) depth += 1;
    if (depth === 0) {
      last = match.index + match[0].length;
      children.push({ xml: body.slice(start, last), tag });
    }
  }
  return { children, rest: rest + body.slice(last) };
}

export function groupTopLevelCases(xml: string, repoRoot: string): string {
  const open = OPEN_TESTSUITES.exec(xml);
  const close = xml.lastIndexOf('</testsuites>');
  if (!open || close === -1) return xml;
  const bodyStart = open.index + open[0].length;
  const { children, rest } = topLevelChildren(xml.slice(bodyStart, close));
  if (!children.some((child) => child.tag === 'testcase')) return xml;

  const byFile = new Map<string, string[]>();
  const kept: string[] = [];
  for (const child of children) {
    if (child.tag !== 'testcase') {
      kept.push(child.xml);
      continue;
    }
    const openTag = OPEN_TESTCASE.exec(child.xml)?.[0] ?? '';
    const file = attribute(openTag, 'file');
    const name = file ? relative(repoRoot, unescapeXml(file)) : 'unknown';
    const renamed = child.xml.replace(/\sclassname="[^"]*"/, ` classname="${escapeXml(name)}"`);
    byFile.set(name, [...(byFile.get(name) ?? []), renamed]);
  }

  const suites = [...byFile].map(([name, cases]) => {
    const failures = cases.filter((c) => /<failure\b/.test(c)).length;
    const skipped = cases.filter((c) => /<skipped\b/.test(c)).length;
    const time = cases.reduce(
      (sum, c) => sum + Number(attribute(OPEN_TESTCASE.exec(c)?.[0] ?? '', 'time') ?? 0),
      0
    );
    return [
      `<testsuite name="${escapeXml(name)}" tests="${cases.length}" failures="${failures}" errors="0" skipped="${skipped}" time="${time.toFixed(6)}">`,
      ...cases,
      '</testsuite>',
    ].join('\n');
  });

  return [xml.slice(0, bodyStart), ...kept, ...suites, rest.trim(), xml.slice(close)]
    .filter((part) => part !== '')
    .join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('Usage: junit-group-by-file.ts <report.xml>...');
    process.exit(1);
  }
  for (const file of files) {
    if (!existsSync(file)) {
      console.log(`::warning::${file} was not written, so there is nothing to group`);
      continue;
    }
    writeFileSync(file, groupTopLevelCases(readFileSync(file, 'utf8'), process.cwd()));
  }
}
