#!/usr/bin/env python3
"""Generate the TPM Skill Dashboard HTML page.

Usage:
  python3 generate_dashboard.py
  python3 generate_dashboard.py --cursor ~/.cursor/skills --claude ~/.claude/skills

Discovers managed TPM skill packages (tpm-*, tpmo-*, workiva-*, plus anything
listed in .tpm-skills-manifest.json) from both host directories, checks the
install manifest against GitHub, and writes a self-contained HTML file to /tmp/.
Prints the output path to stdout.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

INSTALL_PROMPT = """\
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Install into both Cursor (~/.cursor/skills/) and Claude Code (~/.claude/skills/)
unless I say I only use one.

Steps:
1. Create a unique temp directory with `INSTALL_TMP="$(mktemp -d "${TMPDIR:-/tmp}/tpm-skills-install.XXXXXX")"`,
   then shallow-clone (--depth 1) https://github.com/Workiva/tpm-skills.git to `$INSTALL_TMP`.
   If HTTPS fails, fall back to git@github.com:Workiva/tpm-skills.git (or the reverse if I use SSH).
2. Run `bash "$INSTALL_TMP/scripts/install.sh" --all --force`
   unless I only use one product (then `--cursor` or `--claude` instead of `--all`).
   This copies installable skills (skips ci-review), writes
   `.tpm-skills-manifest.json` in each target directory with `source_commit`
   (from the clone when .git exists, otherwise from git ls-remote for the ref),
   `installed_at`, `ref`, and the list of installed skills, and on `--force`
   also removes leftover tpm-* / tpmo-* dest folders that left the repo (renames and deletions; workiva-* is not pruned).
3. Remove `$INSTALL_TMP`
4. List the installed skills to verify
5. Show me what skills are available with a brief description
   and an example prompt I can try for each"""

SKIP_DIRS = {"ci-review"}
MANAGED_PREFIXES = ("tpm-", "tpmo-", "workiva-")
ICON_PALETTE = (
    ("#0c1a12", "#66cc66"),
    ("#0b1220", "#7cbeff"),
    ("#1a1208", "#fbad17"),
    ("#1a1020", "#d5b1eb"),
    ("#1a0f0c", "#ff9966"),
    ("#0c1919", "#5eead4"),
)

HERE = Path(__file__).resolve().parent
GITHUB_BLOB_BASE = "https://github.com/Workiva/tpm-skills/blob/master/skills"
FENCE_PREFIX = "\ufffcTPMFENCE:"
TEMPLATE_TOKEN_RE = re.compile(
    r"\{\{(CSS|SKILLS_DATA|INSTALL_PROMPT|VERSION_STATUS)\}\}"
)


def to_display_name(dirname: str) -> str:
    uppers = {"tpm", "tpmo", "raid", "ai", "mcp", "csv", "rag", "jql"}
    return " ".join(
        p.upper() if p.lower() in uppers else p.capitalize()
        for p in dirname.split("-")
    )


def mono_glyph(dirname: str) -> str:
    parts = [p for p in dirname.split("-") if p.lower() not in {"tpm", "tpmo", "workiva"}]
    if not parts:
        parts = dirname.split("-")
    letters = "".join(p[0] for p in parts if p).upper()
    return (letters[:2] if letters else dirname[:2].upper()) or "SK"


def parse_frontmatter(text: str) -> dict:
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.DOTALL)
    if not m:
        return {}
    fm = m.group(1)
    result: dict = {"_body": text[m.end() :]}
    for key in ("name", "description", "version"):
        multi = re.search(rf"^{key}:\s*>-\s*\n((?:\s+.+\n?)+)", fm, re.MULTILINE)
        if multi:
            result[key] = re.sub(r"\s+", " ", multi.group(1)).strip()
            continue
        single = re.search(rf"^{key}:\s*(.+)", fm, re.MULTILINE)
        if single:
            result[key] = single.group(1).strip().strip("\"'")
    tags = []
    bracket = re.search(r"^tags:\s*\[([^\]]*)\]", fm, re.MULTILINE)
    if bracket:
        tags = [t.strip().strip("\"'") for t in bracket.group(1).split(",") if t.strip()]
    else:
        block = re.search(r"^tags:\s*\n((?:\s+-\s+.+\n?)+)", fm, re.MULTILINE)
        if block:
            tags = re.findall(r"-\s+(.+)", block.group(1))
            tags = [t.strip().strip("\"'") for t in tags]
    result["tags"] = tags
    return result


def extract_triggers(desc: str) -> list:
    triggers = re.findall(r'["“”]([^"“”]+)["“”]', desc)
    if triggers:
        return triggers
    m = re.search(r"Triggers?(?:\s+on|:)\s+(.+?)(?:\.|$)", desc)
    if m:
        return [t.strip() for t in m.group(1).split(",") if t.strip()]
    return []


def extract_triggers_from_body(body: str) -> list:
    triggers = []
    for line in body.splitlines():
        m = re.match(r"\*\*Trigger:\*\*\s*(.+)", line)
        if m:
            phrase = re.sub(r"^User provides?\s+", "", m.group(1).strip().rstrip("."), flags=re.IGNORECASE)
            if phrase:
                triggers.append(phrase)
    return triggers


def generate_summary(raw_desc: str) -> str:
    s = raw_desc
    for marker in ("Triggers on ", "Triggers:", "Trigger:", "Use when ", "Run this once "):
        idx = s.find(marker)
        if idx > 10:
            s = s[:idx].rstrip(" .,;-").rstrip() + "."
            break
    m = re.search(r'[.,]\s*"', s)
    if m and m.start() > 20:
        s = s[: m.start()].rstrip(" .,;-").rstrip() + "."
    m2 = re.match(r"(.+?\.)\s", s)
    if m2 and len(m2.group(1)) >= 15:
        s = m2.group(1)
    return re.sub(r"\*\*(.+?)\*\*", r"\1", s)


def html_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def html_unescape_min(text: str) -> str:
    return (
        text.replace("&quot;", '"')
        .replace("&gt;", ">")
        .replace("&lt;", "<")
        .replace("&amp;", "&")
    )


def safe_href(url: str, skill_name: str) -> str | None:
    """Allow http(s)/mailto, in-page fragments, and repo-relative paths. Drop other schemes."""
    url = url.strip()
    if not url:
        return None
    lowered = url.lower()
    if lowered.startswith(("javascript:", "data:", "vbscript:", "file:")):
        return None
    if url.startswith("//"):
        return None
    if lowered.startswith(("http://", "https://", "mailto:")):
        return url
    if url.startswith("#"):
        return url
    scheme = url.split("/", 1)[0]
    if ":" in scheme:
        return None
    path = url.split("#", 1)[0]
    if "\\" in path:
        return None
    parts: list[str] = []
    for part in path.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            return None
        parts.append(part)
    rel = "/".join(parts)
    if not rel or not skill_name:
        return None
    return f"{GITHUB_BLOB_BASE}/{skill_name}/{rel}"


def inline_md(text: str, skill_name: str = "") -> str:
    text = html_escape(text)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)

    def link_sub(match: re.Match) -> str:
        label, href_esc = match.group(1), match.group(2)
        href = safe_href(html_unescape_min(href_esc), skill_name)
        if not href:
            return label
        return f'<a href="{html_escape(href)}" rel="noopener noreferrer">{label}</a>'

    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link_sub, text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<!\*)\*(.+?)\*(?!\*)", r"<em>\1</em>", text)
    return text


def _is_table_row(line: str) -> bool:
    s = line.strip()
    return s.startswith("|") and s.count("|") >= 2


def _is_table_sep(line: str) -> bool:
    s = line.strip().replace(" ", "").replace("|", "")
    return bool(s) and set(s) <= {"-", ":"}


def markdown_to_html(md: str, skill_name: str = "") -> str:
    """Render common SKILL.md constructs to HTML (stdlib only)."""
    md = md.replace("\r\n", "\n").strip()
    fences: list[str] = []

    def stash_fence(match: re.Match) -> str:
        lang = html_escape(match.group(1) or "")
        code = html_escape(match.group(2).rstrip("\n"))
        fences.append(
            f'<pre class="md-code"><code data-lang="{lang}">{code}</code></pre>'
        )
        return f"\n{FENCE_PREFIX}{len(fences) - 1}\ufffc\n"

    md = re.sub(r"```(\w*)\n(.*?)```", stash_fence, md, flags=re.DOTALL)

    def md_inline(value: str) -> str:
        return inline_md(value, skill_name)

    lines = md.split("\n")
    out: list[str] = []
    i = 0
    skipped_title = False
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line.startswith(FENCE_PREFIX):
            idx = int(line.strip()[len(FENCE_PREFIX) :].rstrip("\ufffc"))
            out.append(fences[idx])
            i += 1
            continue
        if line.strip() in ("---", "***"):
            out.append("<hr>")
            i += 1
            continue
        heading = re.match(r"^(#{1,4})\s+(.+)$", line)
        if heading:
            if not skipped_title and heading.group(1) == "#":
                skipped_title = True
                i += 1
                continue
            level = min(max(len(heading.group(1)), 2), 4)
            tag = f"h{level}"
            out.append(f"<{tag}>{md_inline(heading.group(2).strip())}</{tag}>")
            i += 1
            continue
        if line.lstrip().startswith(">"):
            quotes = []
            while i < len(lines) and lines[i].lstrip().startswith(">"):
                quotes.append(re.sub(r"^>\s?", "", lines[i]))
                i += 1
            out.append(f"<blockquote>{md_inline(' '.join(quotes))}</blockquote>")
            continue
        if _is_table_row(line):
            rows = []
            while i < len(lines) and _is_table_row(lines[i]):
                if not _is_table_sep(lines[i]):
                    cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                    rows.append(cells)
                i += 1
            if rows:
                head, *body = rows
                thead = "<tr>" + "".join(f"<th>{md_inline(c)}</th>" for c in head) + "</tr>"
                tbody = "".join(
                    "<tr>" + "".join(f"<td>{md_inline(c)}</td>" for c in row) + "</tr>"
                    for row in body
                )
                out.append(
                    f'<div class="md-table"><table><thead>{thead}</thead><tbody>{tbody}</tbody></table></div>'
                )
            continue
        if re.match(r"^(\s*)([-*]|\d+\.)\s+(.+)$", line):
            ordered = bool(re.match(r"^\s*\d+\.", line))
            tag = "ol" if ordered else "ul"
            items = []
            while i < len(lines):
                m = re.match(r"^(\s*)([-*]|\d+\.)\s+(.+)$", lines[i])
                if not m:
                    break
                items.append(f"<li>{md_inline(m.group(3))}</li>")
                i += 1
            out.append(f"<{tag}>{''.join(items)}</{tag}>")
            continue
        para = [line]
        i += 1
        while (
            i < len(lines)
            and lines[i].strip()
            and not re.match(r"^(#{1,4}\s|---|\s*[-*]\s|\s*\d+\.|\s*>|\|)", lines[i])
            and not lines[i].startswith(FENCE_PREFIX)
        ):
            para.append(lines[i])
            i += 1
        out.append(f"<p>{md_inline(' '.join(para))}</p>")
    return "\n".join(out)


def file_kind(relative_path: str) -> str:
    name = relative_path.replace("\\", "/")
    if name == "SKILL.md":
        return "Instructions"
    if name == "process-reference.md":
        return "Process guide"
    if name.startswith("references/"):
        return "Reference"
    if name.startswith("scripts/"):
        return "Script"
    return "File"


def list_package_files(skill_dir: Path) -> list[dict]:
    files = []
    for path in sorted(skill_dir.rglob("*")):
        if not path.is_file():
            continue
        if any(part.startswith(".") for part in path.relative_to(skill_dir).parts):
            continue
        rel = str(path.relative_to(skill_dir)).replace("\\", "/")
        try:
            size = path.stat().st_size
        except OSError:
            size = 0
        files.append({"relativePath": rel, "sizeBytes": size, "kind": file_kind(rel)})
    return files


def read_manifest(skills_dir: Path) -> dict:
    path = skills_dir / ".tpm-skills-manifest.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def is_managed(dirname: str, manifest_names: set[str]) -> bool:
    if dirname in SKIP_DIRS:
        return False
    if dirname in manifest_names:
        return True
    return dirname.startswith(MANAGED_PREFIXES)


def remote_head_sha() -> str:
    try:
        out = subprocess.run(
            ["git", "ls-remote", "https://github.com/Workiva/tpm-skills.git", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip().split()[0]
    except Exception:
        pass
    try:
        env = os.environ.copy()
        env["GIT_SSH_COMMAND"] = "ssh -o ConnectTimeout=5"
        out = subprocess.run(
            ["git", "ls-remote", "git@github.com:Workiva/tpm-skills.git", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            env=env,
        )
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip().split()[0]
    except Exception:
        pass
    return ""


def check_version(host_dirs: list[tuple[str, Path]]) -> tuple[str, str]:
    shas = []
    for _host, path in host_dirs:
        if not path.is_dir():
            continue
        sha = read_manifest(path).get("source_commit") or ""
        if sha:
            shas.append(sha)
    if not shas:
        return (
            "unknown",
            "Could not determine version status. Re-run the install prompt to write a manifest.",
        )
    remote = remote_head_sha()
    if not remote:
        return ("unknown", "Could not determine version status.")
    if all(sha == remote for sha in shas):
        return ("up-to-date", "All skills are up to date.")
    return ("update-available", "Updates available — click to see how to update.")


def discover_in_dir(host: str, skills_dir: Path, manifest_names: set[str]) -> dict[str, dict]:
    found: dict[str, dict] = {}
    if not skills_dir.is_dir():
        return found
    try:
        entries = sorted(skills_dir.iterdir())
    except OSError:
        return found
    for entry in entries:
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        if not is_managed(entry.name, manifest_names):
            continue
        skill_md = entry / "SKILL.md"
        if not skill_md.is_file():
            continue
        try:
            content = skill_md.read_text(encoding="utf-8")
        except OSError:
            continue
        fm = parse_frontmatter(content)
        if not fm:
            continue
        raw_desc = fm.get("description", "")
        body = fm.get("_body", "")
        triggers = extract_triggers(raw_desc) or extract_triggers_from_body(body)
        files = list_package_files(entry)
        found[entry.name] = {
            "name": entry.name,
            "displayName": to_display_name(entry.name),
            "command": f"/{entry.name}",
            "summary": generate_summary(raw_desc) or raw_desc,
            "version": fm.get("version", ""),
            "tags": fm.get("tags") or [],
            "triggerPhrases": triggers,
            "bodyHtml": markdown_to_html(body.strip(), entry.name),
            "files": files,
            "fileCount": len(files),
            "sources": [{"host": host, "path": str(entry)}],
            "githubPath": f"skills/{entry.name}/",
        }
    return found


def merge_skills(host_dirs: list[tuple[str, Path]]) -> list[dict]:
    merged: dict[str, dict] = {}
    for host, path in host_dirs:
        manifest = read_manifest(path)
        names = set(manifest.get("skills") or [])
        for name, skill in discover_in_dir(host, path, names).items():
            if name not in merged:
                merged[name] = skill
                continue
            existing = merged[name]
            existing["sources"].extend(skill["sources"])
            if skill["fileCount"] > existing["fileCount"]:
                existing["files"] = skill["files"]
                existing["fileCount"] = skill["fileCount"]
                existing["bodyHtml"] = skill["bodyHtml"]
    skills = []
    for i, skill in enumerate(sorted(merged.values(), key=lambda s: s["displayName"].lower())):
        bg, fg = ICON_PALETTE[i % len(ICON_PALETTE)]
        hosts = sorted({src["host"] for src in skill["sources"]})
        both = set(hosts) >= {"cursor", "claude"}
        skill["mono"] = mono_glyph(skill["name"])
        skill["iconBg"] = bg
        skill["iconFg"] = fg
        skill["installNote"] = "Installed for Cursor and Claude Code" if both else ""
        skills.append(skill)
    return skills


def load_shell_css() -> str:
    return (HERE / "dashboard_shell.css").read_text(encoding="utf-8")


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TPM Skills Dashboard</title>
  <style>
{{CSS}}
  </style>
</head>
<body>
  <div class="app">
    <div id="catalogView" class="view is-on">
      <div class="main-pad">
        <div class="heading">
          <div style="flex:1;min-width:0">
            <h1>TPM Skills</h1>
            <p>Every TPM-managed skill found on this machine. Click a card for instructions, files, and the slash command.</p>
          </div>
          <button type="button" class="theme-btn" id="themeBtn">Light</button>
          <button type="button" class="badge unknown" id="versionBadge"></button>
        </div>
        <div class="toolbar">
          <label class="search-wrap">
            <input id="searchInput" type="search" placeholder="Search skills..." autocomplete="off">
          </label>
          <div class="tabs" id="tabs"></div>
        </div>
      </div>
      <div class="scroll">
        <div class="cards" id="cards"></div>
      </div>
    </div>
    <div id="detailView" class="view detail"></div>
  </div>
  <div class="modal" id="updateModal">
    <div class="modal-box">
      <h3>Update available</h3>
      <p>Your installed TPM skills are behind the latest repo. Copy the prompt and paste it into Cursor or Claude Code.</p>
      <div class="prewrap"><div class="bar"><span>install prompt</span><button type="button" class="btn" style="width:auto;height:28px;margin:0;padding:0 10px" id="copyInstall">Copy</button></div>
        <pre id="installPromptText"></pre>
      </div>
      <button type="button" class="btn" id="closeUpdate">Close</button>
    </div>
  </div>
  <script>
    var skillsData = {{SKILLS_DATA}};
    var versionStatus = "{{VERSION_STATUS}}";
    var installPrompt = {{INSTALL_PROMPT}};
    var FAV_KEY = "tpm-skill-dashboard-favorites";
    var THEME_KEY = "tpm-skill-dashboard-theme";
    var filter = "all";
    var query = "";
    var selected = null;
    var escMap = {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"};
    function esc(s) { return s ? String(s).replace(/[&<>"']/g, function(c){ return escMap[c]; }) : ""; }
    function favs() {
      try { return JSON.parse(localStorage.getItem(FAV_KEY) || "[]"); } catch (e) { return []; }
    }
    function setFavs(list) {
      try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch (e) {}
    }
    function isFav(name) { return favs().indexOf(name) !== -1; }
    function toggleFav(name, ev) {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      var list = favs();
      var i = list.indexOf(name);
      if (i === -1) list.push(name); else list.splice(i, 1);
      setFavs(list);
      render();
    }
    function theme() { return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"; }
    function applyTheme(mode) {
      document.documentElement.setAttribute("data-theme", mode);
      try { localStorage.setItem(THEME_KEY, mode); } catch (e) {}
      var btn = document.getElementById("themeBtn");
      btn.textContent = mode === "light" ? "Dark" : "Light";
      btn.setAttribute("aria-label", mode === "light" ? "Switch to dark mode" : "Switch to light mode");
    }
    function counts() {
      var f = favs();
      return {
        all: skillsData.length,
        favorites: skillsData.filter(function(s){ return f.indexOf(s.name) !== -1; }).length
      };
    }
    function visible() {
      var list = skillsData.slice();
      if (filter === "favorites") list = list.filter(function(s){ return isFav(s.name); });
      var q = query.trim().toLowerCase();
      if (q) {
        list = list.filter(function(s){
          return [s.name, s.displayName, s.summary, s.command, s.installNote].join(" ").toLowerCase().indexOf(q) !== -1;
        });
      }
      return list;
    }
    function cardHtml(skill) {
      var note = skill.installNote ? '<div class="note">' + esc(skill.installNote) + "</div>" : "";
      return '<div class="scard" role="button" tabindex="0" data-name="' + esc(skill.name) + '">' +
        '<div class="shead">' +
          '<div class="mono" style="background:' + skill.iconBg + ';color:' + skill.iconFg + '">' + esc(skill.mono) + "</div>" +
          '<div style="min-width:0;flex:1">' +
            '<div class="sname">' + esc(skill.displayName) + "</div>" +
            note +
          "</div>" +
          '<button type="button" class="fav' + (isFav(skill.name) ? " on" : "") + '" data-fav="' + esc(skill.name) + '" aria-label="Favorite">♥</button>' +
        "</div>" +
        '<p class="sum">' + esc(skill.summary) + "</p>" +
        '<div class="foot"><span class="files">' + skill.fileCount + " files</span></div>" +
      "</div>";
    }
    function renderCatalog() {
      var c = counts();
      document.getElementById("tabs").innerHTML =
        '<button type="button" class="tab' + (filter === "all" ? " on" : "") + '" data-filter="all">All <span class="n">' + c.all + "</span></button>" +
        '<button type="button" class="tab' + (filter === "favorites" ? " on" : "") + '" data-filter="favorites">Favorites <span class="n">' + c.favorites + "</span></button>";
      var list = visible();
      var root = document.getElementById("cards");
      if (!list.length) {
        root.className = "";
        root.innerHTML = '<div class="empty">' + (query ? "No skills match \"" + esc(query) + "\"." : "No skills in this view.") + "</div>";
        return;
      }
      root.className = "cards";
      root.innerHTML = list.map(cardHtml).join("");
    }
    function formatSize(n) {
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
      return (n / (1024 * 1024)).toFixed(1) + " MB";
    }
    function copyText(btn, text) {
      var original = btn.textContent;
      var ok = function(){ btn.textContent = "Copied"; setTimeout(function(){ btn.textContent = original; }, 1400); };
      var fail = function(){ btn.textContent = "Copy failed"; setTimeout(function(){ btn.textContent = original; }, 1800); };
      function fallback() {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        var succeeded = false;
        try { succeeded = document.execCommand("copy"); } catch (err) {}
        document.body.removeChild(ta);
        if (succeeded) ok(); else fail();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok).catch(fallback);
        return;
      }
      fallback();
    }
    function showCatalog() {
      selected = null;
      document.getElementById("catalogView").classList.add("is-on");
      document.getElementById("detailView").classList.remove("is-on");
      document.getElementById("detailView").innerHTML = "";
      renderCatalog();
    }
    function renderDetail(skill) {
      var files = (skill.files || []).map(function(f){
        return '<div class="file-card"><div class="file-kind">' + esc(f.kind || "File") + '</div><div class="file-name">' +
          esc(f.relativePath) + '</div><div class="file-size">' + formatSize(f.sizeBytes) + "</div></div>";
      }).join("");
      var triggers = (skill.triggerPhrases || []).map(function(t){ return '<span class="chip">“' + esc(t) + "”</span>"; }).join("");
      var note = skill.installNote ? '<span class="meta-chip">' + esc(skill.installNote) + "</span>" : "";
      document.getElementById("detailView").innerHTML =
        '<div class="detail-page">' +
          '<button type="button" class="back" id="backBtn">← All skills</button>' +
          '<div class="detail-h">' +
            '<div class="mono" style="width:56px;height:56px;border-radius:15px;font-size:21px;background:' + skill.iconBg + ";color:" + skill.iconFg + '">' + esc(skill.mono) + "</div>" +
            "<div style='min-width:0;flex:1'><h2>" + esc(skill.displayName) + "</h2>" +
            '<p class="lede">' + esc(skill.summary) + "</p></div>" +
            '<button type="button" class="fav' + (isFav(skill.name) ? " on" : "") + '" id="detailFav" style="font-size:22px" aria-label="Favorite">♥</button>' +
          "</div>" +
          '<div class="meta-row">' +
            '<button type="button" class="cmd-btn" id="copyCmd"><code>' + esc(skill.command) + "</code> Copy</button>" +
            (skill.version ? '<span class="meta-chip">v' + esc(skill.version) + "</span>" : "") +
            '<span class="meta-chip">' + skill.fileCount + " files</span>" +
            note +
          "</div>" +
          (triggers ? '<div class="try-block"><div class="try-label">Try saying</div><div class="chip-row">' + triggers + "</div></div>" : "") +
          '<article class="prose">' + (skill.bodyHtml || "<p>No instructions found.</p>") + "</article>" +
          '<section class="pack"><h3>In this package</h3><div class="file-grid">' + files + "</div></section>" +
        "</div>";
      document.getElementById("backBtn").addEventListener("click", function(e){
        e.preventDefault();
        e.stopPropagation();
        showCatalog();
      });
      document.getElementById("detailFav").addEventListener("click", function(e){ toggleFav(skill.name, e); });
      document.getElementById("copyCmd").addEventListener("click", function(){ copyText(this, skill.command); });
    }
    function openSkill(name) {
      var skill = skillsData.filter(function(s){ return s.name === name; })[0];
      if (!skill) return;
      selected = name;
      document.getElementById("catalogView").classList.remove("is-on");
      document.getElementById("detailView").classList.add("is-on");
      renderDetail(skill);
    }
    function render() {
      if (selected) {
        openSkill(selected);
      } else {
        showCatalog();
      }
    }
    function initBadge() {
      var badge = document.getElementById("versionBadge");
      if (versionStatus === "up-to-date") { badge.className = "badge ok"; badge.textContent = "Up to date"; }
      else if (versionStatus === "update-available") {
        badge.className = "badge warn"; badge.textContent = "Update available";
        badge.onclick = function(){ document.getElementById("updateModal").classList.add("open"); };
      } else { badge.className = "badge unknown"; badge.textContent = "Unknown"; }
    }
    document.getElementById("tabs").addEventListener("click", function(e){
      var btn = e.target.closest("[data-filter]");
      if (!btn) return;
      filter = btn.getAttribute("data-filter");
      showCatalog();
    });
    document.getElementById("cards").addEventListener("click", function(e){
      var favBtn = e.target.closest("[data-fav]");
      if (favBtn) { toggleFav(favBtn.getAttribute("data-fav"), e); return; }
      var card = e.target.closest("[data-name]");
      if (!card) return;
      openSkill(card.getAttribute("data-name"));
    });
    document.getElementById("cards").addEventListener("keydown", function(e){
      if (e.key !== "Enter" && e.key !== " ") return;
      var card = e.target.closest("[data-name]");
      if (!card) return;
      e.preventDefault();
      openSkill(card.getAttribute("data-name"));
    });
    document.getElementById("themeBtn").addEventListener("click", function(){
      applyTheme(theme() === "light" ? "dark" : "light");
    });
    document.getElementById("installPromptText").textContent = installPrompt;
    document.getElementById("copyInstall").onclick = function(){ copyText(this, installPrompt); };
    document.getElementById("closeUpdate").onclick = function(){ document.getElementById("updateModal").classList.remove("open"); };
    document.getElementById("updateModal").onclick = function(e){ if (e.target === this) this.classList.remove("open"); };
    document.getElementById("searchInput").addEventListener("input", function(e){ query = e.target.value; showCatalog(); });
    document.addEventListener("keydown", function(e){
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); document.getElementById("searchInput").focus();
      }
      if (e.key === "Escape") {
        document.getElementById("updateModal").classList.remove("open");
        if (selected) showCatalog();
      }
    });
    try { applyTheme(localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"); }
    catch (e) { applyTheme("dark"); }
    initBadge();
    showCatalog();
  </script>
</body>
</html>
"""


def json_for_html(value) -> str:
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/")


def fill_template(template: str, values: dict[str, str]) -> str:
    """Substitute {{TOKENS}} in one pass so skill HTML cannot rewrite later tokens."""

    def repl(match: re.Match) -> str:
        return values[match.group(1)]

    return TEMPLATE_TOKEN_RE.sub(repl, template)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate the TPM skill dashboard HTML.")
    parser.add_argument("--cursor", default=str(Path.home() / ".cursor" / "skills"))
    parser.add_argument("--claude", default=str(Path.home() / ".claude" / "skills"))
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    host_dirs = [
        ("cursor", Path(os.path.expanduser(args.cursor))),
        ("claude", Path(os.path.expanduser(args.claude))),
    ]
    skills = merge_skills(host_dirs)
    version_status, _message = check_version(host_dirs)

    html = fill_template(
        HTML_TEMPLATE,
        {
            "CSS": load_shell_css(),
            "SKILLS_DATA": json_for_html(skills),
            "INSTALL_PROMPT": json_for_html(INSTALL_PROMPT),
            "VERSION_STATUS": version_status,
        },
    )

    ts = datetime.now().strftime("%Y-%m-%d-%H%M%S")
    out_path = f"/tmp/tpm-skill-dashboard-{ts}.html"
    Path(out_path).write_text(html, encoding="utf-8")
    print(out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
