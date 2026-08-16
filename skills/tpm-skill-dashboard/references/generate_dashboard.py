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
   This copies installable skills (skips skills/ci-review) and writes
   `.tpm-skills-manifest.json` in each target directory with `source_commit`
   (from the clone when .git exists, otherwise from git ls-remote for the ref),
   `installed_at`, `ref`, and the list of installed skills.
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
        files.append({"relativePath": rel, "sizeBytes": size})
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
            "body": body.strip()[:12000],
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
                existing["body"] = skill["body"]
    skills = []
    for i, skill in enumerate(sorted(merged.values(), key=lambda s: s["displayName"].lower())):
        bg, fg = ICON_PALETTE[i % len(ICON_PALETTE)]
        hosts = sorted({src["host"] for src in skill["sources"]})
        if set(hosts) >= {"cursor", "claude"}:
            scope = "both"
        else:
            scope = hosts[0] if hosts else "local"
        skill["mono"] = mono_glyph(skill["name"])
        skill["iconBg"] = bg
        skill["iconFg"] = fg
        skill["scope"] = scope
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
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">W</div>
        <div class="brand-name">TPM Skills</div>
      </div>
      <label class="search-wrap">
        <input id="searchInput" type="search" placeholder="Search skills…" autocomplete="off">
        <span class="hint">⌘K</span>
      </label>
      <div class="nav-lab">Library</div>
      <nav id="libraryNav"></nav>
      <div class="nav-lab">Tags</div>
      <nav id="tagNav"></nav>
      <div class="side-foot">
        <div>
          <div style="color:#e4e4e7;font-weight:600">Local machine</div>
          <div id="hostHint" style="font-size:11px;color:#52525b"></div>
        </div>
      </div>
    </aside>
    <main class="main">
      <div id="catalogView">
        <div class="main-pad">
          <div class="heading">
            <div style="flex:1;min-width:0">
              <h1 id="pageTitle">All Skills <span class="pill" id="pagePill">Managed install</span></h1>
              <p id="pageSub">Every TPM-managed skill found on this machine. Click a card for instructions, files, and the slash command.</p>
            </div>
            <button type="button" class="badge unknown" id="versionBadge"></button>
          </div>
          <div class="tabs" id="tabs"></div>
        </div>
        <div class="scroll">
          <div class="cards" id="cards"></div>
        </div>
      </div>
      <div id="detailView" class="detail" hidden></div>
    </main>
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
    var hostHint = {{HOST_HINT}};
    var FAV_KEY = "tpm-skill-dashboard-favourites";
    var FILTERS = [
      { key: "all", label: "All Skills", sub: "Every TPM-managed skill on this machine." },
      { key: "favourites", label: "Favourites", sub: "Skills you have starred in this dashboard file." },
      { key: "cursor", label: "Cursor", sub: "Installed under ~/.cursor/skills." },
      { key: "claude", label: "Claude", sub: "Installed under ~/.claude/skills." },
      { key: "updates", label: "Updates", sub: "Shown when the local install is behind GitHub." }
    ];
    var filter = "all";
    var query = "";
    var tagFilter = "";
    var selected = null;
    var escMap = {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"};
    function esc(s) { return s ? String(s).replace(/[&<>"']/g, function(c){ return escMap[c]; }) : ""; }
    function favs() {
      try { return JSON.parse(localStorage.getItem(FAV_KEY) || "[]"); } catch (e) { return []; }
    }
    function setFavs(list) { localStorage.setItem(FAV_KEY, JSON.stringify(list)); }
    function isFav(name) { return favs().indexOf(name) !== -1; }
    function toggleFav(name, ev) {
      if (ev) ev.stopPropagation();
      var list = favs();
      var i = list.indexOf(name);
      if (i === -1) list.push(name); else list.splice(i, 1);
      setFavs(list);
      render();
    }
    function inHost(skill, host) {
      return skill.sources.some(function(s){ return s.host === host; });
    }
    function counts() {
      var f = favs();
      return {
        all: skillsData.length,
        favourites: skillsData.filter(function(s){ return f.indexOf(s.name) !== -1; }).length,
        cursor: skillsData.filter(function(s){ return inHost(s, "cursor"); }).length,
        claude: skillsData.filter(function(s){ return inHost(s, "claude"); }).length,
        updates: versionStatus === "update-available" ? skillsData.length : 0
      };
    }
    function visible() {
      var list = skillsData.slice();
      if (filter === "favourites") list = list.filter(function(s){ return isFav(s.name); });
      else if (filter === "cursor") list = list.filter(function(s){ return inHost(s, "cursor"); });
      else if (filter === "claude") list = list.filter(function(s){ return inHost(s, "claude"); });
      else if (filter === "updates") list = versionStatus === "update-available" ? list : [];
      if (tagFilter) list = list.filter(function(s){ return (s.tags || []).indexOf(tagFilter) !== -1; });
      var q = query.trim().toLowerCase();
      if (q) {
        list = list.filter(function(s){
          return [s.name, s.displayName, s.summary, s.command].join(" ").toLowerCase().indexOf(q) !== -1;
        });
      }
      return list;
    }
    function allTags() {
      var map = {};
      skillsData.forEach(function(s){
        (s.tags || []).forEach(function(t){ map[t] = (map[t] || 0) + 1; });
      });
      return Object.keys(map).sort().map(function(t){ return { tag: t, n: map[t] }; });
    }
    function renderNav() {
      var c = counts();
      document.getElementById("libraryNav").innerHTML = FILTERS.map(function(item){
        var on = filter === item.key ? " active" : "";
        return '<button type="button" class="nav-btn' + on + '" data-filter="' + item.key + '">' +
          esc(item.label) + '<span class="count">' + c[item.key] + "</span></button>";
      }).join("");
      document.getElementById("tagNav").innerHTML = allTags().map(function(t){
        var on = tagFilter === t.tag ? " active" : "";
        return '<button type="button" class="nav-btn' + on + '" data-tag="' + esc(t.tag) + '">' +
          esc(t.tag) + '<span class="count">' + t.n + "</span></button>";
      }).join("") || '<div style="padding:8px;color:#52525b;font-size:12px">No tags in frontmatter.</div>';
      document.getElementById("libraryNav").onclick = function(e){
        var btn = e.target.closest("[data-filter]");
        if (!btn) return;
        filter = btn.getAttribute("data-filter");
        selected = null;
        render();
      };
      document.getElementById("tagNav").onclick = function(e){
        var btn = e.target.closest("[data-tag]");
        if (!btn) return;
        var t = btn.getAttribute("data-tag");
        tagFilter = tagFilter === t ? "" : t;
        selected = null;
        render();
      };
    }
    function cardHtml(skill) {
      var chips = (skill.tags || []).slice(0, 3).map(function(t){
        return '<span class="chip">' + esc(t) + "</span>";
      }).join("");
      return '<button type="button" class="scard" data-name="' + esc(skill.name) + '">' +
        '<div class="shead">' +
          '<div class="mono" style="background:' + skill.iconBg + ';color:' + skill.iconFg + '">' + esc(skill.mono) + "</div>" +
          '<div style="min-width:0;flex:1">' +
            '<div class="sname">' + esc(skill.displayName) + ' <span class="scope">' + esc(skill.scope) + "</span></div>" +
            '<div class="src">' + esc(skill.sources.map(function(s){ return s.path; }).join(" · ")) + "</div>" +
          "</div>" +
          '<button type="button" class="fav' + (isFav(skill.name) ? " on" : "") + '" data-fav="' + esc(skill.name) + '" aria-label="Favourite">♥</button>' +
        "</div>" +
        '<p class="sum">' + esc(skill.summary) + "</p>" +
        '<div class="foot">' + chips + '<span class="files">' + skill.fileCount + " files</span></div>" +
      "</button>";
    }
    function renderCatalog() {
      var heading = FILTERS.filter(function(f){ return f.key === filter; })[0];
      document.getElementById("pageTitle").innerHTML = esc(heading.label) + ' <span class="pill" id="pagePill">' + (tagFilter ? esc(tagFilter) : "Managed install") + "</span>";
      document.getElementById("pageSub").textContent = heading.sub;
      var c = counts();
      document.getElementById("tabs").innerHTML = FILTERS.map(function(item){
        return '<button type="button" class="tab' + (filter === item.key ? " on" : "") + '" data-filter="' + item.key + '">' +
          esc(item.label) + ' <span class="n">' + c[item.key] + "</span></button>";
      }).join("");
      document.getElementById("tabs").onclick = function(e){
        var btn = e.target.closest("[data-filter]");
        if (!btn) return;
        filter = btn.getAttribute("data-filter");
        selected = null;
        render();
      };
      var list = visible();
      var root = document.getElementById("cards");
      if (!list.length) {
        root.className = "";
        root.innerHTML = '<div class="empty">' + (query ? "No skills match “" + esc(query) + "”." : "No skills in this view.") + "</div>";
        return;
      }
      root.className = "cards";
      root.innerHTML = list.map(cardHtml).join("");
      root.onclick = function(e){
        var favBtn = e.target.closest("[data-fav]");
        if (favBtn) { toggleFav(favBtn.getAttribute("data-fav"), e); return; }
        var card = e.target.closest("[data-name]");
        if (!card) return;
        selected = card.getAttribute("data-name");
        render();
      };
    }
    function formatSize(n) {
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
      return (n / (1024 * 1024)).toFixed(1) + " MB";
    }
    function copyText(btn, text) {
      var done = function(){ var o = btn.textContent; btn.textContent = "Copied"; setTimeout(function(){ btn.textContent = o; }, 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done);
      else done();
    }
    function renderDetail(skill) {
      var files = (skill.files || []).map(function(f){
        return '<div class="file-row"><span>' + esc(f.relativePath) + "</span><span>" + formatSize(f.sizeBytes) + "</span></div>";
      }).join("");
      var triggers = (skill.triggerPhrases || []).map(function(t){ return '<span class="chip">"' + esc(t) + '"</span>'; }).join(" ");
      var paths = skill.sources.map(function(s){ return s.host + ": " + s.path; }).join("\n");
      document.getElementById("detailView").innerHTML =
        '<div class="detail-main">' +
          '<button type="button" class="back" id="backBtn">← All skills</button>' +
          '<div class="detail-h">' +
            '<div class="mono" style="width:56px;height:56px;border-radius:15px;font-size:21px;background:' + skill.iconBg + ";color:" + skill.iconFg + '">' + esc(skill.mono) + "</div>" +
            "<div style='min-width:0;flex:1'><h2>" + esc(skill.displayName) + ' <span class="scope">' + esc(skill.scope) + "</span></h2>" +
            "<p>" + esc(skill.summary) + "</p></div>" +
            '<button type="button" class="fav' + (isFav(skill.name) ? " on" : "") + '" id="detailFav" style="font-size:22px">♥</button>' +
          "</div>" +
          (triggers ? '<div style="margin-top:16px">' + triggers + "</div>" : "") +
          '<div class="prewrap"><div class="bar"><span>SKILL.md</span><span>markdown</span></div><pre>' + esc(skill.body || "No SKILL.md body.") + "</pre></div>" +
          '<div class="prewrap" style="margin-top:12px"><div class="bar"><span>Files</span><span>' + skill.fileCount + "</span></div>" + files + "</div>" +
        "</div>" +
        '<aside class="detail-aside">' +
          '<div class="kv"><span>Command</span><b>' + esc(skill.command) + "</b></div>" +
          '<div class="kv"><span>Version</span><b>' + esc(skill.version || "—") + "</b></div>" +
          '<div class="kv"><span>Scope</span><b>' + esc(skill.scope) + "</b></div>" +
          '<div class="kv"><span>Files</span><b>' + skill.fileCount + "</b></div>" +
          '<div class="nav-lab">Installed at</div><div class="pathbox">' + esc(paths) + "</div>" +
          '<div class="nav-lab">Repo path</div><div class="pathbox">' + esc(skill.githubPath) + "</div>" +
          '<button type="button" class="btn" id="copyCmd">Copy ' + esc(skill.command) + "</button>" +
        "</aside>";
      document.getElementById("backBtn").onclick = function(){ selected = null; render(); };
      document.getElementById("detailFav").onclick = function(e){ toggleFav(skill.name, e); };
      document.getElementById("copyCmd").onclick = function(){ copyText(this, skill.command); };
    }
    function render() {
      renderNav();
      var catalog = document.getElementById("catalogView");
      var detail = document.getElementById("detailView");
      var skill = selected ? skillsData.filter(function(s){ return s.name === selected; })[0] : null;
      if (skill) {
        catalog.hidden = true;
        detail.hidden = false;
        renderDetail(skill);
      } else {
        catalog.hidden = false;
        detail.hidden = true;
        renderCatalog();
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
    document.getElementById("hostHint").textContent = hostHint;
    document.getElementById("installPromptText").textContent = installPrompt;
    document.getElementById("copyInstall").onclick = function(){ copyText(this, installPrompt); };
    document.getElementById("closeUpdate").onclick = function(){ document.getElementById("updateModal").classList.remove("open"); };
    document.getElementById("updateModal").onclick = function(e){ if (e.target === this) this.classList.remove("open"); };
    document.getElementById("searchInput").addEventListener("input", function(e){ query = e.target.value; selected = null; render(); });
    document.addEventListener("keydown", function(e){
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); document.getElementById("searchInput").focus();
      }
      if (e.key === "Escape") {
        document.getElementById("updateModal").classList.remove("open");
        if (selected) { selected = null; render(); }
      }
    });
    initBadge();
    render();
  </script>
</body>
</html>
"""


def json_for_html(value) -> str:
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/")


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
    present = [h for h, p in host_dirs if p.is_dir()]
    host_hint = " + ".join(present) if present else "no skill dirs found"

    html = (
        HTML_TEMPLATE.replace("{{CSS}}", load_shell_css())
        .replace("{{SKILLS_DATA}}", json_for_html(skills))
        .replace("{{INSTALL_PROMPT}}", json_for_html(INSTALL_PROMPT))
        .replace("{{VERSION_STATUS}}", version_status)
        .replace("{{HOST_HINT}}", json_for_html(host_hint))
    )

    ts = datetime.now().strftime("%Y-%m-%d-%H%M%S")
    out_path = f"/tmp/tpm-skill-dashboard-{ts}.html"
    Path(out_path).write_text(html, encoding="utf-8")
    print(out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
