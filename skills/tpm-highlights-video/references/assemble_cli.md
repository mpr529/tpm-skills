# assemble.py command-line reference

Supporting material for [`../SKILL.md`](../SKILL.md). The steps in SKILL.md say which of these flags to use and when; exit codes and what to do about each are in [SKILL.md — Exit codes](../SKILL.md#exit-codes).

```
python3 <path-to-this-skill>/scripts/assemble.py --manifest PATH [options]

  --manifest PATH        required (except with --check, --install, or --list-clips)
  --output-dir DIR       default ~/Desktop
  --output-name NAME     output filename (default highlights.mp4)
  --quality Q            draft | delivery (default delivery)
  --snapshots            write key frames to <output-dir>/snapshots/ for review
  --check                report toolchain status and exit
  --install              install whatever is missing (never sudo) and exit
                         (with --dry-run: print the install plan, run nothing)
  --list-clips DIR       print video files in DIR (non-recursive) and exit
  --validate-only        validate the manifest and exit
  --dry-run              print the plan and every command, render nothing
  --force                overwrite an existing output file
  --keep-intermediates   keep build/ (the generated composition) for inspection
  --npm-registry URL     registry for the HyperFrames and build-package downloads only
  --ffmpeg PATH          override the ffmpeg binary
  --ffprobe PATH         override the ffprobe binary
  -v, --verbose          stream FFmpeg and HyperFrames output
```

What the rendered reel looks like (title card, section cards, lower-thirds, wipes, end slate), its timing, and the brand colours are in [`highlights_edit.md`](highlights_edit.md).
