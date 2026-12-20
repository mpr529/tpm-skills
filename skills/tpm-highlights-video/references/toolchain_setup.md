# Toolchain setup

Companion to [SKILL.md](../SKILL.md#step-1--set-up-the-toolchain-install-only-what-is-missing). Follow this in Task 1 Step 1, after the Step 0 Node check passes, and whenever `--check` or a render reports a missing tool or an npm login error. The assembler installs only what is missing, and only after the user says yes.

## Check, plan, install

```
node <path-to-this-skill>/scripts/assemble.ts --check
```

If it exits `0`, report the toolchain lines and move on.

If it exits `2`, do not install anything yet. Print the plan first; it runs nothing:

```
node <path-to-this-skill>/scripts/assemble.ts --install --dry-run
```

Show the user what `--check` reported missing and every command the plan lists. On Windows, say plainly that the `winget` commands pass `--accept-package-agreements` and `--accept-source-agreements`, accepting those agreements for them. Ask:

> "These are the installs I'd run. Go ahead?"

Run the installer only after an explicit yes. It never runs anything with administrator rights:

```
node <path-to-this-skill>/scripts/assemble.ts --install
```

If they say no, stop and leave the commands with them. After an install, tell the user exactly what was installed. If `--install` stops because a step needs administrator rights or `nvm` (Linux), show them the printed command, ask them to run it in their own terminal (it asks for their password when administrator rights are needed), and re-run `--check` once they say it finished.

If `--check` or a render fails with an npm login error (`E401`, `E403`, `ENEEDAUTH`), ask whether to refresh their registry login or fetch HyperFrames and the build packages from the public registry. If they choose the public registry, add `--npm-registry https://registry.npmjs.org` to **every** assembler command in this session. It never changes their npm config. An integrity mismatch (`EINTEGRITY`) is not a login problem: show the message to the user and stop instead of retrying against another registry.

## Cursor Cloud Agents (Linux)

A Cursor Cloud Agent VM can render a reel. FFmpeg is already installed, and the tpm-skills environment installs Node 26 or newer under `/usr/local/lib/nodejs-26.*`. Check the Node that runs first with `node -p process.versions.node`: in a workspace with several repositories, another repository's setup can leave an older Node first on `PATH`. If it prints below 26, put `/usr/local/lib/nodejs-26.*/bin` first on `PATH`, or run `nvm install 26`.

The VM's private registry returns `E403` for the Chrome download package (`@puppeteer/browsers`) that `hyperframes browser ensure` needs, so skip the login question there. Add `--npm-registry https://registry.npmjs.org` to every assembler command from the start, including `--check` and `--install`. `--install` then downloads chrome-headless-shell into `~/.cache/hyperframes/chrome`, with no administrator rights needed. To reuse a chrome-headless-shell already on disk, set `HYPERFRAMES_BROWSER_PATH` to its binary before running the assembler.
