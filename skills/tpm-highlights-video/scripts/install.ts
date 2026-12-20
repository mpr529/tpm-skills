import { fontFaces } from './composition.ts';
import {
  ADELLE_FACES,
  DOCTOR_NAME_WIDTH,
  EXIT_OK,
  type FontFace,
  HYPERFRAMES_VERSION,
  NODE_MIN_MAJOR,
  type RunResult,
  SpawnError,
  system,
  type System,
  ToolchainError,
} from './core.ts';
import { pinsSummary, redactUrls } from './setup.ts';
import { quoteArgv } from './text_format.ts';
import {
  type Args,
  hyperframesArgv,
  installHelp,
  neutralCwd,
  npmRegistry,
  parseDoctor,
  type RenderTools,
  resolveMediaTools,
  resolveRenderTools,
  resolveToolchain,
  runQuiet,
  type Toolchain,
} from './toolchain.ts';

// --- Install ---------------------------------------------------------------------------------

export interface InstallStep {
  item: string;
  argv: string[];
  needsSudo?: boolean;
  /** nvm is a shell function, so only the user's own shell can run it. */
  needsShell?: boolean;
  note?: string;
}

/** Only the steps for what is actually missing, in dependency order. */
export function installPlan(
  args: Pick<Args, 'ffmpeg' | 'ffprobe' | 'npmRegistry'>,
  sys: System = system()
): InstallStep[] {
  const { platform, which } = sys;
  const steps: InstallStep[] = [];

  const packageStep = ({
    item,
    brew,
    apt,
    winget,
  }: {
    item: string;
    brew: string;
    apt: string;
    winget: string;
  }): InstallStep => {
    if (platform === 'darwin') {
      const brewBin = which('brew');
      if (!brewBin) {
        throw new ToolchainError(
          installHelp(`Homebrew is needed to install ${item}`, {
            found: 'no `brew` on PATH',
            needed: 'Homebrew',
          })
        );
      }
      return { item, argv: [brewBin, 'install', brew] };
    }
    if (platform === 'win32') {
      const wingetBin = which('winget');
      if (!wingetBin) {
        throw new ToolchainError(
          installHelp(`winget is needed to install ${item}`, {
            found: 'no `winget` on PATH',
            needed: 'winget',
          })
        );
      }
      return {
        item,
        argv: [
          wingetBin,
          'install',
          '--id',
          winget,
          '-e',
          '--accept-package-agreements',
          '--accept-source-agreements',
        ],
        note: "accepts the winget package and source agreements on the user's behalf",
      };
    }
    if (which('apt-get')) {
      return { item, argv: ['sudo', 'apt-get', 'install', '-y', apt], needsSudo: true };
    }
    if (which('dnf')) return { item, argv: ['sudo', 'dnf', 'install', '-y', apt], needsSudo: true };
    throw new ToolchainError(
      installHelp(`no package manager found for ${item}`, {
        found: 'neither apt-get nor dnf',
        needed: item,
      })
    );
  };

  try {
    resolveMediaTools({ args, sys });
  } catch (error) {
    if (!(error instanceof ToolchainError)) throw error;
    steps.push(
      packageStep({ item: 'FFmpeg', brew: 'ffmpeg', apt: 'ffmpeg', winget: 'Gyan.FFmpeg' })
    );
  }

  let render: RenderTools;
  try {
    render = resolveRenderTools({ args, sys, runDoctor: false });
  } catch (error) {
    if (!(error instanceof ToolchainError)) throw error;
    // Linux distributions package a Node.js too old for HyperFrames, so Linux gets nvm.
    steps.push(
      platform === 'darwin' || platform === 'win32'
        ? packageStep({ item: 'Node.js', brew: 'node', apt: 'nodejs', winget: 'OpenJS.NodeJS.LTS' })
        : { item: 'Node.js', argv: ['nvm', 'install', String(NODE_MIN_MAJOR)], needsShell: true }
    );
    const registry = npmRegistry(args, sys.env);
    const hyperframes = ['npx', '-y'];
    if (registry) hyperframes.push('--registry', registry);
    hyperframes.push(`hyperframes@${HYPERFRAMES_VERSION}`, 'browser', 'ensure');
    return [...steps, { item: 'HyperFrames', argv: hyperframes }];
  }

  const doctor = runQuiet({
    runner: sys.runner,
    argv: hyperframesArgv(render, 'doctor', '--json'),
    cwd: neutralCwd(),
  });
  const rows = parseDoctor(doctor ? doctor.stdout : '');
  if (!rows.some((row) => row.name === 'Chrome' && row.ok)) {
    steps.push({ item: 'HyperFrames Chrome', argv: hyperframesArgv(render, 'browser', 'ensure') });
  }
  return steps;
}

export function installPlanReport(steps: readonly InstallStep[]): string {
  if (!steps.length) return 'tpm-highlights-video: nothing to install';
  const lines = ['tpm-highlights-video: --install would run (nothing has been run):'];
  for (const step of steps) {
    lines.push(`  ${step.item}:`);
    lines.push(`    ${quoteArgv(step.argv)}`);
    if (step.needsSudo)
      lines.push(
        '    needs administrator rights (sudo): the user runs this one; --install stops here'
      );
    if (step.needsShell) {
      lines.push('    nvm is a shell function: the user runs this one; --install stops here');
    }
    if (step.note) lines.push(`    note: ${step.note}`);
  }
  return lines.join('\n');
}

export type Emit = (line: string) => void;

export function runInstall(
  args: Pick<Args, 'ffmpeg' | 'ffprobe' | 'npmRegistry'>,
  { emit, dryRun = false, sys = system() }: { emit: Emit; dryRun?: boolean; sys?: System }
): number {
  const steps = installPlan(args, sys);
  if (dryRun) {
    emit(installPlanReport(steps));
    return EXIT_OK;
  }
  if (!steps.length) emit('tpm-highlights-video: nothing to install');
  for (const step of steps) {
    if (step.needsSudo) {
      throw new ToolchainError(
        `tpm-highlights-video: installing ${step.item} needs administrator rights (sudo), so it was not run.\n\n` +
          `  Ask the user to run:  ${quoteArgv(step.argv)}\n` +
          '  then re-run --install.'
      );
    }
    if (step.needsShell) {
      throw new ToolchainError(
        `tpm-highlights-video: installing ${step.item} needs nvm, which only runs in the user's shell, so it was not run.\n\n` +
          `  Ask the user to run:  ${quoteArgv(step.argv)}\n` +
          '  (without nvm, install it first, or take Node.js 26 from nodejs.org)\n' +
          '  then re-run --install.'
      );
    }
    emit(`tpm-highlights-video: installing ${step.item}`);
    emit(`  ${quoteArgv(step.argv)}`);
    let proc: RunResult;
    try {
      proc = sys.runner(step.argv, { cwd: neutralCwd(), stdout: 'inherit', stderr: 'inherit' });
    } catch (error) {
      if (!(error instanceof SpawnError)) throw error;
      throw new ToolchainError(
        installHelp(`could not start the installer: ${error.message}`, {
          found: 'installer failed to launch',
          needed: step.item,
        })
      );
    }
    if (proc.status !== 0) {
      throw new ToolchainError(
        installHelp(`installing ${step.item} exited ${proc.status}`, {
          found: 'package install failed',
          needed: step.item,
        })
      );
    }
  }
  emit(toolchainReport(resolveToolchain(args, sys)));
  return EXIT_OK;
}

export function usesAdelle(faces: readonly FontFace[]): boolean {
  return (
    faces.length === ADELLE_FACES.length &&
    faces.every(
      ([name, weight], i) => ADELLE_FACES[i]?.[0] === name && ADELLE_FACES[i]?.[1] === weight
    )
  );
}

export function toolchainReport(tc: Toolchain, faces: readonly FontFace[] = fontFaces()): string {
  const lines = [
    'tpm-highlights-video: toolchain OK',
    `  ffmpeg:        ${tc.media.ffmpeg} (${tc.media.version})`,
    `  ffprobe:       ${tc.media.ffprobe}`,
    `  node:          ${tc.render.node} (v${tc.render.nodeVersion})`,
    `  hyperframes:   ${HYPERFRAMES_VERSION} via ${tc.render.npx}` +
      (tc.render.registry ? ` (registry ${redactUrls(tc.render.registry)})` : ''),
  ];
  for (const { name, ok, detail } of tc.render.doctor) {
    lines.push(`  doctor ${`${name}:`.padEnd(DOCTOR_NAME_WIDTH)} ${ok ? 'ok' : 'FAIL'}  ${detail}`);
  }
  lines.push(`  npm:           ${tc.render.npm}`);
  lines.push(`  build deps:    ${pinsSummary()} (installed into build/deps/ at render)`);
  lines.push(
    `  brand font:    ${usesAdelle(faces) ? 'Adelle Sans' : 'Source Sans 3 (Adelle stand-in)'}`
  );
  return lines.join('\n');
}
