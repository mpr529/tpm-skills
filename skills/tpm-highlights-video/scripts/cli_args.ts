import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import {
  absolute,
  CLIP_EXTENSIONS,
  DEFAULT_OUTPUT_NAME,
  expandUser,
  isFile,
  ManifestError,
  QUALITIES,
  suffix,
  UsageError,
} from './core.ts';
import { pyRepr } from './text_format.ts';
import type { Args } from './toolchain.ts';

// --- Command line ----------------------------------------------------------------------------
// The parser reproduces Python argparse's behaviour for these options, including unique-prefix
// abbreviations (`--man` for `--manifest`), `--flag=value`, and its error wording.

export const USAGE = `usage: assemble.ts [-h] [--manifest MANIFEST] [--output-dir OUTPUT_DIR]
                   [--output-name OUTPUT_NAME] [--check] [--install]
                   [--list-clips DIR] [--validate-only] [--dry-run]
                   [--quality {draft,delivery}] [--snapshots] [--force]
                   [--keep-intermediates] [--npm-registry URL]
                   [--ffmpeg FFMPEG] [--ffprobe FFPROBE] [-v]
`;

export const HELP = `${USAGE}
Assemble a Workiva-branded motion highlights reel from local clips.

options:
  -h, --help            show this help message and exit
  --manifest MANIFEST   path to manifest.json (required unless --check,
                        --install, or --list-clips)
  --output-dir OUTPUT_DIR
                        output folder (default ~/Desktop)
  --output-name OUTPUT_NAME
                        output filename (default ${DEFAULT_OUTPUT_NAME})
  --check               report toolchain status and exit
  --install             install whatever is missing (never as administrator) and exit
  --list-clips DIR      print video files in DIR (non-recursive) and exit
  --validate-only       validate the manifest and exit
  --dry-run             print the plan and every command, render nothing; with
                        --install, print the install plan only
  --quality {draft,delivery}
                        draft for fast previews (default delivery)
  --snapshots           also write key frames to <output-dir>/snapshots/
  --force               overwrite an existing output file
  --keep-intermediates  keep the build/ directory
  --npm-registry URL    npm registry for the npm and npx calls only
  --ffmpeg FFMPEG       override the ffmpeg binary
  --ffprobe FFPROBE     override the ffprobe binary
  -v, --verbose         stream FFmpeg and HyperFrames output
`;

type ValueDest =
  | 'manifest'
  | 'outputDir'
  | 'outputName'
  | 'listClips'
  | 'quality'
  | 'npmRegistry'
  | 'ffmpeg'
  | 'ffprobe';
type FlagDest =
  | 'check'
  | 'install'
  | 'validateOnly'
  | 'dryRun'
  | 'snapshots'
  | 'force'
  | 'keepIntermediates'
  | 'verbose';

type OptionSpec =
  | { strings: readonly string[]; kind: 'help' }
  | { strings: readonly string[]; kind: 'flag'; dest: FlagDest }
  | { strings: readonly string[]; kind: 'value'; dest: ValueDest; choices?: readonly string[] };

const OPTIONS: readonly OptionSpec[] = [
  { strings: ['-h', '--help'], kind: 'help' },
  { strings: ['--manifest'], kind: 'value', dest: 'manifest' },
  { strings: ['--output-dir'], kind: 'value', dest: 'outputDir' },
  { strings: ['--output-name'], kind: 'value', dest: 'outputName' },
  { strings: ['--check'], kind: 'flag', dest: 'check' },
  { strings: ['--install'], kind: 'flag', dest: 'install' },
  { strings: ['--list-clips'], kind: 'value', dest: 'listClips' },
  { strings: ['--validate-only'], kind: 'flag', dest: 'validateOnly' },
  { strings: ['--dry-run'], kind: 'flag', dest: 'dryRun' },
  { strings: ['--quality'], kind: 'value', dest: 'quality', choices: QUALITIES },
  { strings: ['--snapshots'], kind: 'flag', dest: 'snapshots' },
  { strings: ['--force'], kind: 'flag', dest: 'force' },
  { strings: ['--keep-intermediates'], kind: 'flag', dest: 'keepIntermediates' },
  { strings: ['--npm-registry'], kind: 'value', dest: 'npmRegistry' },
  { strings: ['--ffmpeg'], kind: 'value', dest: 'ffmpeg' },
  { strings: ['--ffprobe'], kind: 'value', dest: 'ffprobe' },
  { strings: ['-v', '--verbose'], kind: 'flag', dest: 'verbose' },
];

const OPTION_BY_STRING = new Map(
  OPTIONS.flatMap((spec) => spec.strings.map((name) => [name, spec] as const))
);

const NEGATIVE_NUMBER = /^-\d+$|^-\d*\.\d+$/;

export function defaultArgs(): Args {
  return {
    manifest: null,
    outputDir: null,
    outputName: DEFAULT_OUTPUT_NAME,
    check: false,
    install: false,
    listClips: null,
    validateOnly: false,
    dryRun: false,
    quality: 'delivery',
    snapshots: false,
    force: false,
    keepIntermediates: false,
    npmRegistry: null,
    ffmpeg: null,
    ffprobe: null,
    verbose: false,
  };
}

interface Matched {
  spec: OptionSpec;
  name: string;
  explicit: string | null;
}

function usageError(message: string): UsageError {
  return new UsageError(`tpm-highlights-video: ${message}`);
}

/** argparse's `_parse_optional`: the option an argument names, `null` for a value. */
function matchOption(arg: string): Matched | 'unknown' | null {
  if (!arg.startsWith('-')) return null;
  const exact = OPTION_BY_STRING.get(arg);
  if (exact) return { spec: exact, name: arg, explicit: null };
  if (arg.length === 1) return null;
  const equals = arg.indexOf('=');
  if (equals !== -1) {
    const name = arg.slice(0, equals);
    const spec = OPTION_BY_STRING.get(name);
    if (spec) return { spec, name, explicit: arg.slice(equals + 1) };
  }
  const found: Matched[] = [];
  if (arg.startsWith('--')) {
    const prefix = equals === -1 ? arg : arg.slice(0, equals);
    const explicit = equals === -1 ? null : arg.slice(equals + 1);
    for (const [name, spec] of OPTION_BY_STRING) {
      if (name.startsWith(prefix)) found.push({ spec, name, explicit });
    }
  } else {
    const short = arg.slice(0, 2);
    for (const [name, spec] of OPTION_BY_STRING) {
      if (name === short) found.push({ spec, name, explicit: arg.slice(2) });
      else if (name.startsWith(arg)) found.push({ spec, name, explicit: null });
    }
  }
  if (found.length > 1) {
    throw usageError(
      `ambiguous option: ${arg} could match ${found.map((match) => match.name).join(', ')}`
    );
  }
  if (found[0]) return found[0];
  if (NEGATIVE_NUMBER.test(arg) || arg.includes(' ')) return null;
  return 'unknown';
}

/** Parsed arguments, or `'help'` when `-h`/`--help` came first. Throws `UsageError`. */
export function parseArgs(argv: readonly string[]): Args | 'help' {
  const dashes = argv.indexOf('--');
  // argparse classifies every argument before acting on any, so an ambiguous prefix anywhere
  // is reported even after `--help`.
  for (const arg of dashes === -1 ? argv : argv.slice(0, dashes)) matchOption(arg);

  const args = defaultArgs();
  const extras: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--') {
      extras.push(...argv.slice(index));
      break;
    }
    const matched = matchOption(arg);
    if (matched === null || matched === 'unknown') {
      extras.push(arg);
      continue;
    }
    const { spec } = matched;
    if (spec.kind !== 'value') {
      // `-vh` is `-v -h`: argparse reads clustered short flags one letter at a time.
      const cluster: OptionSpec[] = [];
      let current: OptionSpec = spec;
      let name = matched.name;
      let rest = matched.explicit;
      while (rest !== null) {
        const ignored = usageError(
          `argument ${current.strings.join('/')}: ignored explicit argument ${pyRepr(rest)}`
        );
        if (current.kind === 'value' || name.startsWith('--') || rest === '') throw ignored;
        cluster.push(current);
        name = `-${rest.slice(0, 1)}`;
        const next = OPTION_BY_STRING.get(name);
        if (!next) throw ignored;
        current = next;
        rest = rest.slice(1) || null;
      }
      cluster.push(current);
      for (const flag of cluster) {
        if (flag.kind === 'help') return 'help';
        if (flag.kind === 'flag') args[flag.dest] = true;
      }
      continue;
    }
    const label = `argument ${spec.strings.join('/')}`;
    let value = matched.explicit;
    if (value === null) {
      const next = argv[index + 1];
      if (next === undefined || next === '--' || matchOption(next) !== null) {
        throw usageError(`${label}: expected one argument`);
      }
      value = next;
      index += 1;
    }
    if (spec.choices && !spec.choices.includes(value)) {
      throw usageError(
        `${label}: invalid choice: ${pyRepr(value)} (choose from ${spec.choices.map(pyRepr).join(', ')})`
      );
    }
    if (spec.dest === 'quality') args.quality = value === 'draft' ? 'draft' : 'delivery';
    else args[spec.dest] = value;
  }
  if (extras.length) throw usageError(`unrecognized arguments: ${extras.join(' ')}`);
  return args;
}

/** Absolute paths of video files in `folder`, sorted by name. Not recursive. */
export function listClipFiles(folder: string): string[] {
  const root = expandUser(folder);
  const stat = statSync(root, { throwIfNoEntry: false });
  if (!stat) throw new ManifestError(`tpm-highlights-video: folder not found: ${root}`);
  if (!stat.isDirectory())
    throw new ManifestError(`tpm-highlights-video: not a directory: ${root}`);
  return readdirSync(root)
    .map((name) => ({ name, lower: name.toLowerCase() }))
    .sort((a, b) => (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0))
    .map(({ name }) => path.join(root, name))
    .filter((file) => isFile(file) && CLIP_EXTENSIONS.has(suffix(file).toLowerCase()))
    .map((file) => absolute(file));
}
