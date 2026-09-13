# .zshrc — Workiva TPM MCP Edition

## What is `.zshrc`?

`.zshrc` is a configuration file that runs automatically every time you open a new terminal window on your Mac. Think of it as a startup script for your shell — it sets up your environment, loads tools, and applies shortcuts so everything is ready to go without any manual setup.

On modern Macs (macOS Catalina and later), `zsh` is the default shell, making `.zshrc` the right place for this configuration.

---

## Why should a TPM update this?

As a TPM at Workiva, you're likely coordinating work across **Jira, GitHub, and Monday.com** daily. This `.zshrc` is configured to support **MCP (Model Context Protocol)** — which allows AI tools like Claude to connect directly to those platforms on your behalf.

Without this configuration, MCP servers may fail silently or require manual setup every session. With it, everything authenticates and loads automatically when you open your terminal.

---

## What does each section do?

### 🔑 SSH Agent

Starts the SSH agent and loads your private key(s) from `~/.ssh/`. This is required for GitHub MCP to authenticate. Without a loaded SSH key, GitHub operations will fail silently.

### 🔐 GPG TTY

Sets the terminal for GPG passphrase prompts. If Workiva enforces signed commits, this prevents `git push` from being blocked.

### 🏢 wk CLI

Adds the Workiva CLI to your PATH, loads your Workiva profile, and runs `wk login` to refresh your service tokens. These tokens are what allow MCP servers to authenticate with Jira and Monday.com. If `wk` is not installed yet, this section is skipped at startup so your shell still loads.

> **Note:** If `wk login` is too noisy at startup, you can comment it out and run it manually before starting an MCP session.

### 📂 PATH

Adds `/usr/local/sbin` to your PATH so command-line tools installed via Homebrew are accessible.

### 🖊️ Editor Aliases

Adds short aliases to open your current directory in VS Code (`vs`) or Cursor (`cursor`) from the terminal.

### 💻 Git-Aware Prompt

Customizes your terminal prompt to show your current git branch — **green** when clean, **red** when there are uncommitted changes. Helps you stay oriented without running `git status` constantly.

### 🗺️ Navigation Shortcuts

Adds aliases for common navigation: `ll` for a detailed file list, `devgo` to jump to your Workiva Go source root, and `..` / `.2` through `.6` for jumping up multiple directory levels quickly.

---

## How to install

1. **Back up your existing `.zshrc`** (if you have one):

   ```bash
   cp ~/.zshrc ~/.zshrc.bak
   ```

2. **Review the repository template and your current configuration:**

   ```bash
   open scripts/terminal_helper/.zshrc
   open ~/.zshrc
   ```

3. **Merge only the sections you need** from `scripts/terminal_helper/.zshrc`. Do not replace unrelated aliases, PATH entries, or credentials in your existing file.

4. **Reload your shell:**
   ```bash
   source ~/.zshrc
   ```

---

## Things you may need to update

| Setting      | Location       | What to change                               |
| ------------ | -------------- | -------------------------------------------- |
| SSH key name | `ssh-add` loop | Verify your keys exist in `~/.ssh/`          |
| `wk login`   | wk CLI section | Comment out if you prefer to log in manually |

---

## Questions?

If MCP connections are failing after setup, the echo output in your terminal when opening a new shell is your first diagnostic tool — any `❌` lines will point you to what needs attention.
