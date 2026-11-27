/**
 * Skill hygiene: the things the Workiva/ai-marketplace sync scan flags in a skill folder, caught
 * here first. The skill validator calls `hygieneErrors()` for every skill, so
 * `pnpm validate:skills` (and `pnpm run ci`) fail on:
 *
 * 1. Hardcoded internal hostnames in any text file: `*.workiva.net`, `*.atlassian.net`, and any
 *    `https://…workiva.com` URL. Derive a Jira base URL from an issue's `self` URL, then a
 *    `JIRA_BASE_URL` environment variable, then render plain issue keys.
 * 2. Vendored third-party bundles: a `vendor/` (or similar) directory, a minified or bundled
 *    JavaScript file, or a known library signature in JavaScript or TypeScript. Use an MCP the
 *    host already has (for slide decks, the Google Slides MCP) instead of bundling a library.
 * 3. Scripts that phone home: a network call (`fetch(`, `https` / `http` / `net` imports,
 *    `urllib`, `requests`, `curl`) in `skills/<name>/scripts/`. Do network work through an MCP.
 *
 * A line that documents the rule, or a placeholder the scan cannot tell from a real host, carries
 * `hygiene-ignore: <reason>` and is skipped; a bare `hygiene-ignore` with no reason is not. An
 * existing bundle is allowed one file at a time, with a reason, in
 * `scripts/validate_skills.config.json` under `third_party_bundles_allowed` (keys are
 * `<skill>/<path inside the skill>`).
 *
 * The network rule is a pattern scan, not a sandbox: it catches the common ways a script calls out
 * (`fetch`, HTTP/socket/DNS/`child_process` imports including dynamic ones, Python network
 * modules, and `curl`/`wget` started from code or a shell line), not code that builds a call at
 * run time.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';

import { pyRepr } from './validate-marketplace.ts';

const IGNORE_MARKER = 'hygiene-ignore';
const IGNORE_RE = /hygiene-ignore:\s*\w/;

function ignored(line: string): boolean {
  return IGNORE_RE.test(line);
}

const TEXT_SUFFIXES: ReadonlySet<string> = new Set([
  '.md',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.mts',
  '.py',
  '.sh',
  '.json',
  '.html',
  '.css',
  '.yaml',
  '.yml',
  '.txt',
  '.toml',
]);
const JS_SUFFIXES: ReadonlySet<string> = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts']);
const MAX_TEXT_BYTES = 2_000_000;
export const MAX_SCAN_BYTES = 10_000_000;

const INTERNAL_HOST_RE =
  /\b(?:[a-z0-9-]+\.)*(?:workiva\.net|atlassian\.net)\b|\bhttps?:\/\/(?:[a-z0-9-]+\.)*workiva\.com\b/i;

const VENDOR_DIR_NAMES: ReadonlySet<string> = new Set([
  'vendor',
  'vendors',
  'vendored',
  'third_party',
  'third-party',
  'node_modules',
  'bower_components',
]);
const BUNDLE_NAME_RE = /\.(?:min|bundle|umd|cjs|esm)\.[cm]?js$/i;
const BUNDLE_SIGNATURES: ReadonlyArray<readonly [RegExp, string]> = [
  [/__webpack_require__/, 'a webpack bundle'],
  [/sourceMappingURL=/, 'a source map reference (bundler output)'],
  [/^\/\*!/m, 'a bundled-library license banner'],
  [
    /\bnew\s+(?:PptxGenJS|JSZip)\b|require\(\s*['"](?:pptxgenjs|jszip)['"]/,
    'a PptxGenJS or JSZip import',
  ],
];
const MAX_JS_BYTES = 200_000;
const MINIFIED_LINE_CHARS = 2_000;

const NETWORK_PATTERNS: readonly RegExp[] = [
  /\bfetch\(/g,
  /\bXMLHttpRequest\b|\bnavigator\.sendBeacon\b|\bnew WebSocket\(/g,
  /(?:require\(\s*|from\s+|import\s*\(\s*|import\s+)['"](?:node:)?(?:https?|net|tls|dgram|http2|dns(?:\/promises)?|child_process)['"]/g,
  /^\s*(?:from|import)\s+(?:[\w.]+\s*,\s*)*(?:urllib|requests|httpx|aiohttp|http\.client|socket|ftplib|smtplib|telnetlib)\b/gm,
  /^\s*(?:[\w./-]*\b(?:curl|wget)\b)\s+\S/gm,
  /\b(?:exec\w*|spawn\w*|system|popen|Popen|run|call|check_call|check_output)\s*\(\s*\[?\s*['"`](?:[\w./-]*\/)?(?:curl|wget)\b/g,
  /['"`](?:[\w./-]*\/)?(?:curl|wget)(?:\s+(?:-|https?:|\$|['"`])|['"`]\s*,)/g,
];

const LINE_BREAKS: ReadonlySet<string> = new Set([
  '\n',
  '\r',
  '\v',
  '\f',
  '\x1c',
  '\x1d',
  '\x1e',
  '\x85',
  '\u2028',
  '\u2029',
]);

/** Python's `str.splitlines()`: every line boundary it knows, no trailing empty line. */
function splitlines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    if (!LINE_BREAKS.has(text[index]!)) continue;
    lines.push(text.slice(start, index));
    if (text[index] === '\r' && text[index + 1] === '\n') index++;
    start = index + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

function suffix(path: string): string {
  return extname(path).toLowerCase();
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function relParts(skillPath: string, path: string): string[] {
  return relative(skillPath, path).split(sep);
}

function isText(path: string): boolean {
  return TEXT_SUFFIXES.has(suffix(path)) && statSync(path).size <= MAX_TEXT_BYTES;
}

/** Text with `\r\n` and lone `\r` read as `\n`, as Python's universal newlines do. */
function read(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}

/** Orders paths part by part, the way Python sorts `Path` objects. */
function byParts(a: string, b: string): number {
  const left = a.split(sep);
  const right = b.split(sep);
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const x = left[index]!;
    const y = right[index]!;
    if (x !== y) return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

/** Every file in the skill, skipping `__pycache__`, as absolute paths in Python `Path` order. */
export function skillFiles(skillPath: string): string[] {
  return readdirSync(skillPath, { recursive: true, encoding: 'utf8' })
    .filter((rel) => !rel.split(sep).includes('__pycache__'))
    .map((rel) => join(skillPath, rel))
    .filter(isFile)
    .sort(byParts);
}

function hostnameErrors(skillDir: string, skillPath: string, files: string[]): string[] {
  const errors: string[] = [];
  for (const path of files) {
    if (!isText(path)) continue;
    const rel = relParts(skillPath, path).join('/');
    splitlines(read(path)).forEach((line, index) => {
      if (ignored(line)) return;
      const match = line.match(INTERNAL_HOST_RE);
      if (match) {
        errors.push(
          `[${skillDir}] ${rel}:${index + 1} hardcodes the internal hostname ` +
            `\`${match[0]}\`. Remove it: derive a Jira base URL from an issue's ` +
            '`self` URL, then the JIRA_BASE_URL environment variable, then print plain ' +
            'issue keys. For a placeholder, use an example host such as ' +
            `jira.example.com; for text that documents this rule, add \`${IGNORE_MARKER}: ` +
            '<reason>` to the line.'
        );
      }
    });
  }
  return errors;
}

/** Longest line in code points (Python `len`), counting only lines that could beat the max. */
function longestLine(lines: string[]): number {
  let longest = 0;
  for (const line of lines) {
    if (line.length > longest) longest = Math.max(longest, [...line].length);
  }
  return longest;
}

function bundleReasons(path: string, parts: string[]): string[] {
  const reasons: string[] = [];
  const dir = parts.slice(0, -1).find((part) => VENDOR_DIR_NAMES.has(part.toLowerCase()));
  if (dir !== undefined) reasons.push(`it sits in a \`${dir}/\` directory`);
  if (BUNDLE_NAME_RE.test(basename(path))) {
    reasons.push('its name marks it as a minified or bundled build');
  }
  if (!JS_SUFFIXES.has(suffix(path))) return reasons;
  const { size } = statSync(path);
  if (size > MAX_JS_BYTES) reasons.push(`it is ${Math.floor(size / 1000)} KB of JavaScript`);
  if (size <= MAX_SCAN_BYTES) {
    const text = read(path);
    const signature = BUNDLE_SIGNATURES.find(([pattern]) => pattern.test(text));
    if (signature) reasons.push(`it contains ${signature[1]}`);
    const longest = longestLine(splitlines(text));
    if (longest > MINIFIED_LINE_CHARS) {
      reasons.push(`it is minified (a line of ${longest} characters)`);
    }
  }
  return reasons;
}

export function bundleErrors(
  skillDir: string,
  skillPath: string,
  files: string[],
  allowedFiles: Record<string, string> = {}
): string[] {
  const errors: string[] = [];
  for (const path of files) {
    const parts = relParts(skillPath, path);
    const rel = parts.join('/');
    const key = `${skillDir}/${rel}`;
    if (Object.hasOwn(allowedFiles, key)) continue;
    const reasons = bundleReasons(path, parts);
    if (reasons.length) {
      errors.push(
        `[${skillDir}] ${rel} looks like a vendored third-party ` +
          `bundle (${reasons.join('; ')}). Skills must not ship bundled libraries: ` +
          'delete it and use an MCP the host already has (for slide decks, the Google ' +
          "Slides MCP) or the language's standard library. If this exact file is " +
          `unavoidable, add \`${key}\` to \`third_party_bundles_allowed\` in ` +
          'scripts/validate_skills.config.json with the reason.'
      );
    }
  }
  return errors;
}

export function networkErrors(skillDir: string, skillPath: string, files: string[]): string[] {
  const errors: string[] = [];
  for (const path of files) {
    const parts = relParts(skillPath, path);
    if (parts.length < 2 || parts[0] !== 'scripts' || !isText(path)) continue;
    const rel = parts.join('/');
    const text = read(path);
    const lines = splitlines(text);
    for (const pattern of NETWORK_PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        const number = text.slice(0, match.index).split('\n').length;
        if (number <= lines.length && ignored(lines[number - 1]!)) continue;
        errors.push(
          `[${skillDir}] ${rel}:${number} makes a network call ` +
            `(\`${match[0].trim()}\`). Skill scripts run on the user's machine and ` +
            'must not phone home: fetch data through an MCP in the agent, write it to a ' +
            'file, and have the script read that file. If the call is documented and ' +
            `approved, add \`${IGNORE_MARKER}: <reason>\` to the line.`
        );
      }
    }
  }
  return errors;
}

export function hygieneErrors(
  skillDir: string,
  skillPath: string,
  allowedBundles: Record<string, string>
): string[] {
  const files = skillFiles(skillPath);
  return [
    ...hostnameErrors(skillDir, skillPath, files),
    ...networkErrors(skillDir, skillPath, files),
    ...bundleErrors(skillDir, skillPath, files, allowedBundles),
  ];
}

export function allowlistErrors(allowed: Record<string, unknown>, skillsRoot: string): string[] {
  const errors: string[] = [];
  for (const [key, reason] of Object.entries(allowed).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const slash = key.indexOf('/');
    const skillDir = slash === -1 ? key : key.slice(0, slash);
    const rel = slash === -1 ? '' : key.slice(slash + 1);
    if (!rel || !isFile(join(skillsRoot, skillDir, rel))) {
      errors.push(
        'scripts/validate_skills.config.json `third_party_bundles_allowed` lists ' +
          `${pyRepr(key)}, which is not a file in a skill (use \`<skill>/<path inside the ` +
          'skill>`, one file per entry); remove or fix the entry'
      );
    } else if (typeof reason !== 'string' || !reason.trim()) {
      errors.push(
        'scripts/validate_skills.config.json `third_party_bundles_allowed` entry ' +
          `${pyRepr(key)} needs a reason string`
      );
    }
  }
  return errors;
}
