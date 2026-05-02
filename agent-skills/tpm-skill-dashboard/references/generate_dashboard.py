#!/usr/bin/env python3
"""
Generate the TPM Skill Dashboard HTML page.

Usage: python3 generate_dashboard.py <skills_dir> <env_name>

  skills_dir  Path to the skills directory (e.g. ~/.claude/skills or ~/.cursor/skills)
  env_name    Environment label shown in the header ("Claude Code" or "Cursor")

Outputs the path to the generated HTML file on stdout.
"""

import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

INSTALL_PROMPT = """\
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

Steps:
1. Shallow-clone (--depth 1) git@github.com:Workiva/tpm-skills.git to /tmp/tpm-skills-install
   If SSH fails, fall back to https://github.com/Workiva/tpm-skills.git
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory(ies)
3. Write a .tpm-skills-manifest.json in each target directory with
   the install date, the source_commit (HEAD SHA of the cloned repo,
   obtained via `git -C /tmp/tpm-skills-install rev-parse HEAD`),
   and list of installed skills
4. Remove the temp clone
5. List the installed skills to verify
6. Show me what skills are available with a brief description
   and an example prompt I can try for each"""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def to_display_name(dirname: str) -> str:
    uppers = {"tpm", "raid", "ai", "mcp", "csv", "rag"}
    return " ".join(
        p.upper() if p.lower() in uppers else p.capitalize()
        for p in dirname.split("-")
    )


def parse_frontmatter(text: str) -> dict:
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.DOTALL)
    if not m:
        return {}
    fm = m.group(1)
    result = {}
    for key in ("name", "description", "version"):
        multi = re.search(
            rf"^{key}:\s*>-\s*\n((?:\s+.+\n?)+)", fm, re.MULTILINE
        )
        if multi:
            result[key] = re.sub(r"\s+", " ", multi.group(1)).strip()
            continue
        single = re.search(rf"^{key}:\s*(.+)", fm, re.MULTILINE)
        if single:
            result[key] = single.group(1).strip().strip("\"'")
    result["_body"] = text[m.end() :]
    return result


def extract_role_statement(body: str) -> str:
    lines = body.split("\n")
    found_h1 = False
    para_lines = []
    for line in lines:
        if not found_h1:
            if re.match(r"^#\s+", line):
                found_h1 = True
            continue
        if not para_lines and line.strip() == "":
            continue
        if line.strip() == "" or line.startswith("---"):
            break
        para_lines.append(line)
    return " ".join(para_lines).strip()


def extract_triggers(desc: str) -> list:
    triggers = re.findall(r'["“”]([^"“”]+)["“”]', desc)
    if triggers:
        return triggers
    m = re.search(r"Triggers?(?:\s+on|:)\s+(.+?)(?:\.|$)", desc)
    if m:
        raw = m.group(1)
        return [t.strip() for t in raw.split(",") if t.strip()]
    m = re.search(r"Use when (?:the user asks (?:for |about |to )?)?(.+?)(?:\.|$)", desc, re.IGNORECASE)
    if m:
        raw = m.group(1)
        parts = re.split(r",\s*(?:or\s+)?", raw)
        cleaned = []
        for p in parts:
            p = p.strip().rstrip(".")
            p = re.sub(r"^(?:a |an |to )", "", p, flags=re.IGNORECASE)
            if p:
                cleaned.append(p)
        return cleaned
    return []


def extract_triggers_from_body(body: str) -> list:
    """Fall back to scanning the SKILL.md body for **Trigger:** lines."""
    triggers = []
    for line in body.splitlines():
        m = re.match(r"\*\*Trigger:\*\*\s*(.+)", line)
        if m:
            phrase = m.group(1).strip().rstrip(".")
            phrase = re.sub(r"^User provides?\s+", "", phrase, flags=re.IGNORECASE)
            if phrase:
                triggers.append(phrase)
    return triggers


def generate_summary(raw_desc: str) -> str:
    """Build a clean summary from the frontmatter description."""
    s = raw_desc
    # Cut at trigger/usage markers
    for marker in ("Triggers on ", "Triggers:", "Trigger:", "Use when ", "Run this once "):
        idx = s.find(marker)
        if idx > 10:
            s = s[:idx].rstrip(" .,;-").rstrip() + "."
            break
    # Cut at first quoted trigger phrase
    m = re.search(r'[.,]\s*"', s)
    if m and m.start() > 20:
        s = s[: m.start()].rstrip(" .,;-").rstrip() + "."
    # Take first sentence
    m2 = re.match(r"(.+?\.)\s", s)
    if m2 and len(m2.group(1)) >= 15:
        s = m2.group(1)
    # Strip markdown bold
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    return s


# ---------------------------------------------------------------------------
# Version check
# ---------------------------------------------------------------------------
def check_version(skills_dir: str) -> tuple:
    manifest_path = os.path.join(skills_dir, ".tpm-skills-manifest.json")
    try:
        with open(manifest_path) as f:
            manifest = json.load(f)
        local_sha = manifest.get("source_commit", "")
    except (FileNotFoundError, json.JSONDecodeError, KeyError):
        return (
            "unknown",
            "Could not determine version status. Re-run the install prompt to write a manifest.",
        )

    if not local_sha:
        return (
            "unknown",
            "Could not determine version status. Re-run the install prompt to write a manifest.",
        )

    remote_sha = ""
    try:
        out = subprocess.run(
            ["timeout", "5", "git", "ls-remote", "https://github.com/Workiva/tpm-skills.git", "HEAD"],
            capture_output=True, text=True, timeout=10,
        )
        if out.returncode == 0 and out.stdout.strip():
            remote_sha = out.stdout.strip().split()[0]
    except Exception:
        pass

    if not remote_sha:
        try:
            env = os.environ.copy()
            env["GIT_SSH_COMMAND"] = "ssh -o ConnectTimeout=5"
            out = subprocess.run(
                ["git", "ls-remote", "git@github.com:Workiva/tpm-skills.git", "HEAD"],
                capture_output=True, text=True, timeout=10, env=env,
            )
            if out.returncode == 0 and out.stdout.strip():
                remote_sha = out.stdout.strip().split()[0]
        except Exception:
            pass

    if not remote_sha:
        return ("unknown", "Could not determine version status.")

    if local_sha == remote_sha:
        return ("up-to-date", "All skills are up to date.")
    return ("update-available", "Updates available -- click to see how to update.")


# ---------------------------------------------------------------------------
# Skill discovery
# ---------------------------------------------------------------------------
def discover_skills(skills_dir: str) -> list:
    skills = []
    try:
        entries = sorted(os.listdir(skills_dir))
    except FileNotFoundError:
        return skills

    for entry in entries:
        if not entry.startswith("tpm-"):
            continue
        skill_md = os.path.join(skills_dir, entry, "SKILL.md")
        if not os.path.isfile(skill_md):
            continue
        try:
            with open(skill_md) as f:
                content = f.read()
        except OSError:
            continue

        fm = parse_frontmatter(content)
        if not fm:
            continue

        raw_desc = fm.get("description", "")
        body = content.split("---", 2)[-1] if content.count("---") >= 2 else ""

        triggers = extract_triggers(raw_desc)
        if not triggers:
            triggers = extract_triggers_from_body(body)

        skills.append(
            {
                "name": entry,
                "displayName": to_display_name(entry),
                "command": f"/{entry}",
                "summary": generate_summary(raw_desc),
                "version": fm.get("version", ""),
                "triggerPhrases": triggers,
            }
        )
    return skills


# ---------------------------------------------------------------------------
# HTML template (self-contained)
# ---------------------------------------------------------------------------
HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TPM Skills Dashboard -- {{ENV_NAME}}</title>
  <style>
    :root {
      --wk-green: #66CC66;
      --wk-green-mid: #85DD85;
      --wk-green-light: #E3F8D8;
      --wk-text: #333333;
      --wk-bg: #FFFFFF;
      --wk-warm: #FCF4E8;
      --wk-link: #0074E8;
      --wk-yellow: #FBAD17;
      --wk-yellow-light: #F9CB76;
      --wk-purple: #8C4CBD;
      --wk-purple-light: #D5B1EB;
      --wk-blue-light: #C5E2FF;
      --wk-blue-mid: #7CBEFF;
      --wk-red: #FF6633;
      --wk-salmon: #FF9966;
      --wk-peach: #FFCC99;
      --wk-border: #E0E0E0;
      --wk-bg-alt: #F8F9FA;
      --font-main: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      --max-width: 1100px;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body { font-family: var(--font-main); color: var(--wk-text); background: #F5F0EA; line-height: 1.6; }

    header { background: var(--wk-text); color: var(--wk-bg); padding: 1.25rem 2rem 1rem; text-align: center; }
    header .logo { font-size: 1rem; font-weight: 700; letter-spacing: 2px; color: var(--wk-green); margin-bottom: 0.35rem; }
    header h1 { font-size: 1.5rem; font-weight: 600; margin-bottom: 0.35rem; color: var(--wk-bg); }
    header .meta { font-size: 0.82rem; opacity: 0.8; display: flex; justify-content: center; gap: 1.5rem; flex-wrap: wrap; align-items: center; }

    .version-badge { padding: 0.2rem 0.75rem; border-radius: 12px; font-size: 0.8rem; font-weight: 600; display: inline-flex; align-items: center; gap: 0.35rem; }
    .version-badge.up-to-date { background: var(--wk-green); color: var(--wk-text); }
    .version-badge.update-available { background: var(--wk-yellow); color: var(--wk-text); cursor: pointer; }
    .version-badge.update-available:hover { filter: brightness(1.1); }
    .version-badge.unknown { background: #999; color: white; }

    .quick-start { max-width: var(--max-width); margin: 0.75rem auto 0; padding: 0 1.5rem; }
    .quick-start details { border: 1px solid var(--wk-border); border-radius: 8px; overflow: hidden; }
    .quick-start summary { cursor: pointer; padding: 0.75rem 1rem; font-weight: 600; font-size: 0.92rem; background: var(--wk-bg); border-bottom: 1px solid transparent; display: flex; align-items: center; gap: 0.5rem; list-style: none; }
    .quick-start summary::-webkit-details-marker { display: none; }
    .quick-start summary::before { content: '\25B6'; font-size: 0.7rem; transition: transform 0.2s; color: var(--wk-green); }
    .quick-start details[open] > summary::before { transform: rotate(90deg); }
    .quick-start details[open] > summary { border-bottom-color: var(--wk-border); }
    .quick-start .qs-content { padding: 1rem; background: var(--wk-bg); }
    .quick-start .qs-content p { margin-bottom: 1rem; font-size: 0.95rem; }
    .quick-start .qs-content p:last-child { margin-bottom: 0; }

    .copy-btn { background: var(--wk-bg); border: 1px solid var(--wk-border); border-radius: 4px; padding: 0.3rem 0.6rem; font-size: 0.75rem; cursor: pointer; color: var(--wk-text); transition: all 0.15s; font-family: var(--font-main); }
    .copy-btn:hover { background: var(--wk-bg-alt); border-color: var(--wk-green); }
    .copy-btn.copied { background: var(--wk-green-light); border-color: var(--wk-green); color: var(--wk-text); }

    .controls { max-width: var(--max-width); margin: 0.75rem auto; padding: 0 1.5rem; }

    .search-bar { width: 100%; padding: 0.55rem 1rem 0.55rem 2.5rem; border: 1px solid var(--wk-border); border-radius: 8px; font-size: 0.9rem; font-family: var(--font-main); color: var(--wk-text); background: var(--wk-bg); background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23999' stroke-width='2'%3E%3Ccircle cx='11' cy='11' r='8'/%3E%3Cline x1='21' y1='21' x2='16.65' y2='16.65'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: 0.75rem center; transition: border-color 0.15s; }
    .search-bar:focus { outline: none; border-color: var(--wk-green); box-shadow: 0 0 0 3px rgba(102, 204, 102, 0.15); }

    .skill-count { display: block; margin-top: 0.4rem; font-size: 0.78rem; color: #999; }

    .dashboard { max-width: var(--max-width); margin: 0 auto; padding: 0 1.5rem 2rem; }

    .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 0.75rem; }

    .skill-card { background: var(--wk-blue-light); border: 1px solid #A8D1F5; border-radius: 8px; padding: 1rem; cursor: pointer; transition: all 0.2s; position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .skill-card:hover, .skill-card:focus-visible { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
    .skill-card:focus-visible { outline: 2px solid var(--wk-link); outline-offset: 2px; }
    .skill-card .card-name { font-size: 1rem; font-weight: 600; color: var(--wk-text); flex-grow: 1; display: flex; align-items: center; justify-content: center; }
    .skill-card .card-footer { display: flex; align-items: center; justify-content: flex-end; width: 100%; margin-top: 0.5rem; }
    .skill-card .card-version { font-size: 0.7rem; color: #555; background: rgba(255,255,255,0.5); padding: 0.1rem 0.45rem; border-radius: 4px; }

    .modal-backdrop { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 1000; display: none; align-items: center; justify-content: center; padding: 2rem; animation: fadeIn 0.15s ease; }
    .modal-backdrop.open { display: flex; }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes slideUp { from { transform: translateY(20px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
    .modal { background: var(--wk-bg); border-radius: 12px; max-width: 600px; width: 100%; max-height: 80vh; overflow-y: auto; box-shadow: 0 20px 60px rgba(0,0,0,0.2); animation: slideUp 0.2s ease; }
    .modal-header { padding: 1.5rem 1.5rem 1rem; border-bottom: 1px solid var(--wk-border); display: flex; justify-content: space-between; align-items: flex-start; position: sticky; top: 0; background: var(--wk-bg); border-radius: 12px 12px 0 0; z-index: 1; }
    .modal-header h2 { font-size: 1.35rem; font-weight: 600; color: var(--wk-text); }
    .modal-close { background: none; border: none; font-size: 1.5rem; cursor: pointer; color: #767676; padding: 0.25rem; line-height: 1; border-radius: 4px; transition: all 0.15s; }
    .modal-close:hover { background: var(--wk-bg-alt); color: var(--wk-text); }
    .modal-body { padding: 1.25rem 1.5rem 1.5rem; }
    .modal-command { display: flex; align-items: center; gap: 0.75rem; background: var(--wk-bg-alt); padding: 0.6rem 1rem; border-radius: 6px; margin-bottom: 1.25rem; border: 1px solid var(--wk-border); }
    .modal-command code { font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace; font-size: 1rem; font-weight: 600; color: var(--wk-link); flex-grow: 1; }
    .modal-section { margin-bottom: 1.25rem; }
    .modal-section h3 { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px; color: #767676; margin-bottom: 0.5rem; }
    .modal-section p { font-size: 0.92rem; line-height: 1.55; }
    .modal-triggers { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .trigger-phrase { font-size: 0.82rem; padding: 0.25rem 0.6rem; border-radius: 4px; background: var(--wk-warm); color: var(--wk-text); font-style: italic; }
    .modal-version { font-size: 0.78rem; color: #767676; margin-left: auto; }

    .update-modal-body { padding: 1.25rem 1.5rem 1.5rem; }
    .update-modal-body p { font-size: 0.92rem; line-height: 1.55; margin-bottom: 1rem; }
    .install-block { position: relative; background: var(--wk-warm); border: 1px solid var(--wk-border); border-radius: 6px; padding: 1rem; padding-top: 2.2rem; }
    .install-block pre { font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace; font-size: 0.82rem; line-height: 1.5; white-space: pre-wrap; word-wrap: break-word; color: var(--wk-text); }
    .install-block .copy-btn { position: absolute; top: 0.5rem; right: 0.5rem; }

    .empty-state { text-align: center; padding: 3rem 1.5rem; color: #767676; }
    .empty-state h2 { font-size: 1.3rem; margin-bottom: 0.5rem; color: var(--wk-text); }
    .empty-state p { font-size: 0.95rem; margin-bottom: 1.5rem; }

    footer { max-width: var(--max-width); margin: 0 auto; padding: 1rem; text-align: center; font-size: 0.75rem; color: #999; }

    @media print {
      header { background: white; color: var(--wk-text); }
      header .logo { color: var(--wk-green); }
      header h1 { color: var(--wk-text); }
      .controls, .quick-start, .modal-backdrop { display: none !important; }
      .skill-card { break-inside: avoid; box-shadow: none; border: 1px solid #ccc; }
      .skill-card:hover { transform: none; }
    }

    @media (max-width: 768px) {
      header h1 { font-size: 1.4rem; }
      .card-grid { grid-template-columns: 1fr; }
      .modal { max-height: 90vh; margin: 1rem; }
    }

    @media (max-width: 480px) {
      header { padding: 1.5rem 1rem; }
      .controls, .dashboard, .quick-start { padding-left: 1rem; padding-right: 1rem; }
    }
  </style>
</head>
<body>

  <main id="mainContent">
  <header>
    <div class="logo">WORKIVA</div>
    <h1>TPM Skills Dashboard <span style="font-size:0.55em;font-weight:400;opacity:0.7;">&mdash; {{ENV_NAME}}</span></h1>
    <div class="meta">
      <span id="versionBadge" class="version-badge" role="status" aria-live="polite"></span>
      <span>Generated {{TIMESTAMP}}</span>
      <span id="skillCountHeader"></span>
    </div>
  </header>

  <div class="quick-start">
    <details id="quickStartDetails">
      <summary>Quick Start &mdash; What are TPM Skills?</summary>
      <div class="qs-content">
        <p>TPM Skills are specialized slash commands that automate common Technical Program Management workflows. Each skill provides structured guidance for tasks like writing status reports, managing RAID logs, creating program plans, and more.</p>
        <p>To use a skill, type its <code>/command</code> or use one of its trigger phrases in your conversation. Skills are installed and loaded automatically by your editor.</p>
      </div>
    </details>
  </div>

  <div class="controls">
    <input type="text" class="search-bar" id="searchInput" placeholder="Search skills...">
    <span class="skill-count" id="skillCount"></span>
  </div>

  <div class="dashboard" id="dashboard"></div>

  <footer>
    Generated by tpm-skill-dashboard
  </footer>
  </main>

  <div class="modal-backdrop" id="modalBackdrop" onclick="closeModal(event)">
    <div class="modal" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2 id="modalTitle"></h2>
        <button class="modal-close" aria-label="Close" onclick="closeModal()">&times;</button>
      </div>
      <div class="modal-body" id="modalBody"></div>
    </div>
  </div>

  <div class="modal-backdrop" id="updateModalBackdrop" onclick="closeUpdateModal(event)">
    <div class="modal" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
      <div class="modal-header">
        <h2>Update Available</h2>
        <button class="modal-close" aria-label="Close" onclick="closeUpdateModal()">&times;</button>
      </div>
      <div class="update-modal-body">
        <p>Your installed TPM skills are behind the latest version. Copy the prompt below and paste it into {{ENV_NAME}} to update all skills.</p>
        <div class="install-block">
          <button class="copy-btn" onclick="copyText(this, installPrompt)">Copy</button>
          <pre id="updatePromptText"></pre>
        </div>
      </div>
    </div>
  </div>

  <script>
    var skillsData = {{SKILLS_DATA}};
    var versionStatus = "{{VERSION_STATUS}}";
    var versionMessage = "{{VERSION_MESSAGE}}";
    var installPrompt = {{INSTALL_PROMPT}};

    var escMap = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
    var escRe = /[&<>"']/g;
    function esc(s) { return s ? String(s).replace(escRe, function(c) { return escMap[c]; }) : ''; }

    document.getElementById('updatePromptText').textContent = installPrompt;
    initVersionBanner();
    renderDashboard();
    updateCount();

    document.getElementById('searchInput').addEventListener('input', applyFilters);
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') { closeModal(); closeUpdateModal(); }
    });

    function initVersionBanner() {
      var badge = document.getElementById('versionBadge');
      if (versionStatus === 'up-to-date') {
        badge.className = 'version-badge up-to-date';
        badge.innerHTML = '&#10003; Up to date';
        badge.setAttribute('aria-label', 'Skills are up to date');
      } else if (versionStatus === 'update-available') {
        badge.className = 'version-badge update-available';
        badge.innerHTML = '&#9888; Update available';
        badge.setAttribute('aria-label', 'Skill updates are available -- click to view update instructions');
        badge.setAttribute('role', 'button');
        badge.setAttribute('tabindex', '0');
        badge.onclick = openUpdateModal;
        badge.onkeydown = function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openUpdateModal(); } };
      } else {
        badge.className = 'version-badge unknown';
        badge.innerHTML = '? Unknown';
        badge.setAttribute('aria-label', 'Could not determine version status');
      }
      document.getElementById('skillCountHeader').textContent = skillsData.length + ' skill' + (skillsData.length !== 1 ? 's' : '') + ' installed';
    }

    function openUpdateModal() {
      document.getElementById('updateModalBackdrop').classList.add('open');
      document.getElementById('mainContent').inert = true;
      document.body.style.overflow = 'hidden';
    }

    function closeUpdateModal(event) {
      var backdrop = document.getElementById('updateModalBackdrop');
      if (event && event.currentTarget === backdrop && event.target !== backdrop) return;
      backdrop.classList.remove('open');
      document.getElementById('mainContent').inert = false;
      document.body.style.overflow = '';
    }

    function renderDashboard() {
      var dashboard = document.getElementById('dashboard');
      if (skillsData.length === 0) {
        dashboard.innerHTML = '<div class="empty-state"><h2>No TPM Skills Installed</h2><p>Use the install prompt to get started.</p></div>';
        return;
      }
      var sorted = skillsData.slice().sort(function(a, b) {
        return (a.displayName || '').localeCompare(b.displayName || '');
      });
      var grid = document.createElement('div');
      grid.className = 'card-grid';
      grid.setAttribute('role', 'list');
      sorted.forEach(function(skill) { grid.appendChild(createCard(skill)); });
      dashboard.appendChild(grid);
    }

    function createCard(skill) {
      var card = document.createElement('div');
      card.className = 'skill-card';
      card.setAttribute('role', 'listitem');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', (skill.displayName || '') + ' -- ' + (skill.description || ''));
      card.dataset.name = (skill.displayName || '').toLowerCase();
      card.dataset.desc = (skill.summary || '').toLowerCase();
      card.onclick = function() { openModal(skill); };
      card.onkeydown = function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openModal(skill); } };
      card.innerHTML =
        '<div class="card-name">' + esc(skill.displayName) + '</div>' +
        '<div class="card-footer">' +
          '<span class="card-version">v' + esc(skill.version) + '</span>' +
        '</div>';
      return card;
    }

    function applyFilters() {
      var query = document.getElementById('searchInput').value.toLowerCase().trim();
      document.querySelectorAll('.skill-card').forEach(function(card) {
        var matches = !query || card.dataset.name.includes(query) || card.dataset.desc.includes(query);
        card.style.display = matches ? '' : 'none';
      });
      updateCount();
    }

    function updateCount() {
      var visible = Array.from(document.querySelectorAll('.skill-card')).filter(function(c) { return c.style.display !== 'none'; }).length;
      var total = skillsData.length;
      document.getElementById('skillCount').textContent = 'Showing ' + visible + ' of ' + total + ' skill' + (total !== 1 ? 's' : '');
    }

    function openModal(skill) {
      document.getElementById('modalTitle').textContent = skill.displayName;
      var body = document.getElementById('modalBody');
      body.innerHTML = '';

      var cmdRow = document.createElement('div');
      cmdRow.className = 'modal-command';
      var cmdCode = document.createElement('code');
      cmdCode.textContent = skill.command;
      var cmdCopyBtn = document.createElement('button');
      cmdCopyBtn.className = 'copy-btn';
      cmdCopyBtn.textContent = 'Copy';
      cmdCopyBtn.onclick = function() { copyText(cmdCopyBtn, skill.command); };
      cmdRow.appendChild(cmdCode);
      cmdRow.appendChild(cmdCopyBtn);
      body.appendChild(cmdRow);

      if (skill.summary) {
        var summarySection = document.createElement('div');
        summarySection.className = 'modal-section';
        var summaryH3 = document.createElement('h3');
        summaryH3.textContent = 'Summary';
        var summaryP = document.createElement('p');
        summaryP.textContent = skill.summary;
        summarySection.appendChild(summaryH3);
        summarySection.appendChild(summaryP);
        body.appendChild(summarySection);
      }

      if (skill.triggerPhrases && skill.triggerPhrases.length > 0) {
        var trigSection = document.createElement('div');
        trigSection.className = 'modal-section';
        var trigH3 = document.createElement('h3');
        trigH3.textContent = 'Trigger Phrases';
        var trigDiv = document.createElement('div');
        trigDiv.className = 'modal-triggers';
        skill.triggerPhrases.forEach(function(t) {
          var span = document.createElement('span');
          span.className = 'trigger-phrase';
          span.textContent = '"' + t + '"';
          trigDiv.appendChild(span);
        });
        trigSection.appendChild(trigH3);
        trigSection.appendChild(trigDiv);
        body.appendChild(trigSection);
      }

      if (skill.version) {
        var verRow = document.createElement('div');
        verRow.style.cssText = 'display:flex;justify-content:flex-end;margin-top:0.75rem;';
        var verSpan = document.createElement('span');
        verSpan.className = 'modal-version';
        verSpan.textContent = 'v' + skill.version;
        verRow.appendChild(verSpan);
        body.appendChild(verRow);
      }

      document.getElementById('modalBackdrop').classList.add('open');
      document.getElementById('mainContent').inert = true;
      document.body.style.overflow = 'hidden';
    }

    function closeModal(event) {
      var backdrop = document.getElementById('modalBackdrop');
      if (event && event.currentTarget === backdrop && event.target !== backdrop) return;
      backdrop.classList.remove('open');
      document.getElementById('mainContent').inert = false;
      document.body.style.overflow = '';
    }

    function copyText(btn, text) {
      var onSuccess = function() {
        var orig = btn.textContent;
        btn.textContent = 'Copied!';
        btn.classList.add('copied');
        setTimeout(function() { btn.textContent = orig; btn.classList.remove('copied'); }, 1500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(onSuccess).catch(function() { fallbackCopy(text, onSuccess, btn); });
      } else {
        fallbackCopy(text, onSuccess, btn);
      }
    }

    function fallbackCopy(text, onSuccess, btn) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); onSuccess(); } catch(e) { btn.textContent = 'Failed'; }
      document.body.removeChild(ta);
    }
  </script>

</body>
</html>"""


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <skills_dir> <env_name>", file=sys.stderr)
        sys.exit(1)

    skills_dir = os.path.expanduser(sys.argv[1])
    env_name = sys.argv[2]

    skills = discover_skills(skills_dir)
    version_status, version_message = check_version(skills_dir)
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    skills_json = json.dumps(skills, ensure_ascii=False).replace("</", "<\\/")
    install_json = json.dumps(INSTALL_PROMPT, ensure_ascii=False).replace("</", "<\\/")

    html = HTML_TEMPLATE
    html = html.replace("{{SKILLS_DATA}}", skills_json)
    html = html.replace("{{INSTALL_PROMPT}}", install_json)
    html = html.replace("{{VERSION_STATUS}}", version_status)
    html = html.replace("{{VERSION_MESSAGE}}", version_message)
    html = html.replace("{{TIMESTAMP}}", timestamp)
    html = html.replace("{{ENV_NAME}}", env_name)

    ts = datetime.now().strftime("%Y-%m-%d-%H%M%S")
    out_path = f"/tmp/tpm-skill-dashboard-{ts}.html"
    with open(out_path, "w") as f:
        f.write(html)

    print(out_path)


if __name__ == "__main__":
    main()
