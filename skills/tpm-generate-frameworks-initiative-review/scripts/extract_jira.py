#!/usr/bin/env python3
"""Normalize Jira batch-get results into the capability data the deck generator reads.

  extract_jira.py --initiative-key TPMO-44 --generated 2026-11-03 [--prior-date 2026-10-20] \
      [--fields fields.json] [--out extract.json] RESULT.json [RESULT.json ...]

Each RESULT.json is the output of a `jira_batch_get_issues` call (the saved tool-result file,
or the same JSON written to disk) for the initiative or its L2 epics. Fetch with the changelog
expanded (`expand: "changelog"`). The initiative's `Contents` links (inward issue is an Epic)
define the L2 list and its order.

Prints nothing on success except the output path. Exit codes: 2 bad input, 3 initiative or
epics missing from the inputs (the message lists the keys to fetch), 1 anything else.

Output keys:
  initiative    key, title, status, rag, assignee, status_update, leads, risks
  capabilities  one per L2 in Jira link order (key, name, status, rag, em, pm, roles, eap, ga,
                update, status_update, blockers, risks, shared, moves). roles is a list of
                {role, name} in the order PM, EM, Eng, UX, TPM; unknown roles are left out.
  baseline_date prior review date, else generated minus 14 days
  signals       em_load, role_load, quarter_clusters, green_with_written_risk, stale_updates,
                passed_dates, provisional_language, moves
"""

import argparse
import json
import re
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta

# Fallback custom field ids (see references/deck_contract.md). Override with --fields.
DEFAULT_FIELDS = {
    "status_update": "customfield_24320",
    "rag": "customfield_37121",
    "em": "customfield_39720",
    "pm": "customfield_39721",
    "eap": "customfield_39724",
    "ga": "customfield_39725",
    "ux_designer": "customfield_26220",
    "ux_researcher": "customfield_39722",
}
ROLE_ORDER = ["PM", "EM", "Eng", "UX", "TPM"]
LOAD_ROLES = ["EM", "Eng", "UX"]
EMPTY_SECTION = {"", "-", "none", "n/a", "na", "tbd", "tbh", "none recorded", "none recorded."}
STALE_DAYS = 14
OPEN_DONE = {"Done", "Closed"}


def fail(code, msg):
    print(f"extract_jira: {msg}", file=sys.stderr)
    sys.exit(code)


def parse_iso(value):
    if not value:
        return None
    return datetime.strptime(value[:10], "%Y-%m-%d").date()


def parse_changelog_date(value):
    """Jira renders date field values in the changelog as 31/Dec/26; blank means cleared."""
    if not value:
        return None
    for fmt in ("%d/%b/%y", "%d/%b/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return value


def status_update_date(text):
    """The bracketed date at the start of a Status Update, [10/28/26] or [11/02/2026]."""
    m = re.match(r"\s*\[(\d{1,2})/(\d{1,2})/(\d{2,4})\]", text or "")
    if not m:
        return None
    month, day, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if year < 100:
        year += 2000
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def clean_section(text):
    """Collapse a description section; placeholders and heading-only text count as empty."""
    text = re.sub(r"h2\.\s*Elevated Risks & Issues", "", text or "", flags=re.I)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"^[*\-•]\s*", "", text).strip()
    return "" if text.lower() in EMPTY_SECTION else text


def section(description, name):
    desc = description or ""
    m = re.search(r"h2\.\s*" + re.escape(name) + r"[^\n]*\n(.*?)(?=\nh2\.|\Z)", desc, re.S | re.I)
    if m:
        return clean_section(m.group(1))
    m = re.search(r"\{panel:title=" + re.escape(name) + r"[^}]*\}(.*?)\{panel\}", desc, re.S | re.I)
    return clean_section(m.group(1)) if m else ""


def humanize_mentions(text):
    """Turn `[~first.last]` mentions into `First Last`; other text is left as written."""
    if not text:
        return text

    def one(m):
        parts = [p for p in re.split(r"[._]+", m.group(1).strip()) if p]
        return " ".join(p[:1].upper() + p[1:] for p in parts)

    return re.sub(r"\[~([^\]]+)\]", one, text)


def person_section(description, name):
    """Leads sit under a heading as `h2. Product Manager` then the name on the next line."""
    desc = description or ""
    m = re.search(r"h2\.\s*" + re.escape(name) + r"\s*\n+\s*([^\n]+)", desc, re.I)
    if not m or re.match(r"h\d\.", m.group(1).strip()):
        return None
    return m.group(1).strip()


def person_names(description, *headings):
    """Names under any of the headings. Placeholders and `[~user]` mentions are dropped."""
    names = []
    for heading in headings:
        raw = person_section(description, heading)
        if (raw or "").strip().lower() in EMPTY_SECTION:
            continue
        for part in re.split(r"\s*(?:/|,|;|&| and )\s*", raw or ""):
            part = re.sub(r"\[~[^\]]*\]", "", part).strip()
            if part.lower() not in EMPTY_SECTION and part not in names:
                names.append(part)
    return names


def build_roles(f, ids, desc):
    """Who is on a capability. Jira fields win; description headings fill the gaps."""
    pm = display(f.get(ids["pm"])) or next(iter(person_names(desc, "Product Manager")), None)
    ux = [display(f.get(ids[k])) for k in ("ux_designer", "ux_researcher")]
    ux = [n for n in ux if n] or person_names(desc, "UX Lead", "UXD Lead", "UX Designer")
    ux = list(dict.fromkeys(ux))
    eng = person_names(desc, "Engineering Lead")
    tpm = next(iter(person_names(desc, "PMO Lead")), None) or display(f.get("assignee"))
    found = {
        "PM": pm,
        "EM": display(f.get(ids["em"])),
        "Eng": " / ".join(eng) or None,
        "UX": " / ".join(ux) or None,
        "TPM": tpm,
    }
    return [{"role": r, "name": found[r]} for r in ROLE_ORDER if found[r]]


def display(value):
    return value.get("displayName") if isinstance(value, dict) else value


def field_value(fields, fid):
    value = fields.get(fid)
    if isinstance(value, dict):
        return value.get("value") or value.get("displayName")
    return value


def load_issues(paths):
    issues = {}
    for path in paths:
        try:
            with open(path, encoding="utf-8") as fh:
                payload = json.load(fh)
        except (OSError, json.JSONDecodeError) as e:
            fail(2, f"cannot read {path}: {e}")
        for result in payload.get("results", []):
            data = result.get("data") if isinstance(result, dict) else None
            if data and data.get("key"):
                issues[data["key"]] = data
    return issues


def l2_keys(initiative):
    keys = []
    for link in initiative["fields"].get("issuelinks", []):
        if link.get("type", {}).get("name") != "Contents" or "inwardIssue" not in link:
            continue
        issue = link["inwardIssue"]
        if issue.get("fields", {}).get("issuetype", {}).get("name") == "Epic":
            keys.append(issue["key"])
    return keys


def moves_since(issue, baseline):
    """Date, RAG and status changes recorded after the baseline."""
    out = []
    for history in (issue.get("changelog") or {}).get("histories", []):
        when = history["created"][:10]
        if when < baseline.isoformat():
            continue
        for item in history["items"]:
            name = item.get("field")
            if name in ("EAP Date", "GA Date"):
                out.append(
                    {
                        "date": when,
                        "field": name,
                        "from": parse_changelog_date(item.get("fromString")),
                        "to": parse_changelog_date(item.get("toString")),
                    }
                )
            elif name in ("Program Status", "Program Status RAG", "status"):
                out.append(
                    {
                        "date": when,
                        "field": "RAG" if name != "status" else "Status",
                        "from": item.get("fromString"),
                        "to": item.get("toString"),
                    }
                )
    return out


def build_capability(issue, ids, baseline):
    f = issue["fields"]
    update_text = (field_value(f, ids["status_update"]) or "").strip()
    desc = f.get("description")
    return {
        "key": issue["key"],
        "name": f["summary"].strip(),
        "status": f["status"]["name"],
        "rag": field_value(f, ids["rag"]),
        "em": display(f.get(ids["em"])),
        "pm": display(f.get(ids["pm"])),
        "roles": build_roles(f, ids, desc),
        "assignee": display(f.get("assignee")),
        "eap": f.get(ids["eap"]),
        "ga": f.get(ids["ga"]),
        "update": status_update_date(update_text),
        "status_update": update_text,
        "blockers": section(desc, "Blockers"),
        "risks": section(desc, "Elevated Risks"),
        "shared": [
            link["outwardIssue"]["key"]
            for link in f.get("issuelinks", [])
            if link.get("type", {}).get("name") == "Contents" and "outwardIssue" in link
        ],
        "moves": moves_since(issue, baseline),
    }


def quarter(iso):
    d = parse_iso(iso)
    return f"{d.year} Q{(d.month - 1) // 3 + 1}" if d else None


def compute_signals(caps, generated):
    open_caps = [c for c in caps if c["status"] not in OPEN_DONE]
    in_progress = [c for c in caps if c["status"] == "In Progress"]
    load = defaultdict(lambda: {"open": 0, "at_risk": 0, "keys": []})
    for c in open_caps:
        if not c["em"]:
            continue
        entry = load[c["em"]]
        entry["open"] += 1
        entry["keys"].append(c["key"])
        if c["rag"] and c["rag"].startswith(("At Risk", "Critical")):
            entry["at_risk"] += 1
    role_load = {r: defaultdict(list) for r in LOAD_ROLES}
    for c in open_caps:
        for item in c["roles"]:
            if item["role"] in role_load:
                for name in item["name"].split(" / "):
                    role_load[item["role"]][name].append(c["key"])
    clusters = {}
    for c in open_caps:
        for q in sorted({quarter(d) for d in (c["eap"], c["ga"]) if quarter(d)}):
            entry = clusters.setdefault(q, {"capabilities": 0, "not_started": 0, "keys": []})
            entry["capabilities"] += 1
            entry["not_started"] += c["status"] == "Not Started"
            entry["keys"].append(c["key"])
    stale_cutoff = generated - timedelta(days=STALE_DAYS)
    moves = [{"key": c["key"], **m} for c in caps for m in c["moves"]]
    return {
        "em_load": {k: v for k, v in sorted(load.items(), key=lambda kv: -kv[1]["open"])},
        "role_load": {
            r: {
                n: {"open": len(k), "keys": k}
                for n, k in sorted(v.items(), key=lambda kv: -len(kv[1]))
            }
            for r, v in role_load.items()
        },
        "quarter_clusters": dict(sorted(clusters.items())),
        "green_with_written_risk": [
            c["key"] for c in in_progress if (c["rag"] or "").startswith("On Track") and c["risks"]
        ],
        "stale_updates": [
            c["key"]
            for c in in_progress
            if not c["update"] or parse_iso(c["update"]) < stale_cutoff
        ],
        "passed_dates": [
            {"key": c["key"], "field": f, "date": c[f]}
            for c in in_progress
            for f in ("eap", "ga")
            if c[f] and parse_iso(c[f]) < generated
        ],
        "provisional_language": [
            c["key"]
            for c in in_progress
            if re.search(
                r"provisional|need[s]? confirm|to confirm|dates? (are )?not firm",
                c["status_update"],
                re.I,
            )
        ],
        "moves": moves,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results", nargs="+")
    ap.add_argument("--initiative-key", required=True)
    ap.add_argument("--generated", required=True, help="review generation date, YYYY-MM-DD")
    ap.add_argument("--prior-date", help="date of the previous review deck, YYYY-MM-DD")
    ap.add_argument(
        "--fields",
        help="JSON file mapping status_update, rag, em, pm, eap, ga, ux_designer, ux_researcher to field ids",
    )
    ap.add_argument("--out", default="extract.json")
    args = ap.parse_args()

    try:
        generated = parse_iso(args.generated)
        prior = parse_iso(args.prior_date) if args.prior_date else None
    except ValueError:
        fail(2, "--generated and --prior-date must be YYYY-MM-DD")
    baseline = prior or (generated - timedelta(days=14))
    ids = dict(DEFAULT_FIELDS)
    if args.fields:
        try:
            ids.update(json.load(open(args.fields, encoding="utf-8")))
        except (OSError, json.JSONDecodeError) as e:
            fail(2, f"cannot read --fields: {e}")

    issues = load_issues(args.results)
    initiative = issues.get(args.initiative_key)
    if not initiative:
        fail(3, f"{args.initiative_key} is not in the inputs; fetch it with jira_batch_get_issues")
    kind = initiative["fields"].get("issuetype", {}).get("name")
    if kind != "Initiative":
        fail(2, f"{args.initiative_key} is a {kind}, not an Initiative")

    keys = l2_keys(initiative)
    missing = [k for k in keys if k not in issues]
    if missing:
        fail(
            3, "L2 epics missing from the inputs; fetch with expand=changelog: " + " ".join(missing)
        )

    f = initiative["fields"]
    desc = f.get("description")
    caps = [build_capability(issues[k], ids, baseline) for k in keys]
    out = {
        "initiative": {
            "key": initiative["key"],
            "title": f["summary"].strip(),
            "status": f["status"]["name"],
            "rag": field_value(f, ids["rag"]),
            "assignee": display(f.get("assignee")),
            "status_update": (field_value(f, ids["status_update"]) or "").strip(),
            "leads": {
                "pmo": humanize_mentions(person_section(desc, "PMO Lead")),
                "product": humanize_mentions(person_section(desc, "Product Manager")),
                "engineering": humanize_mentions(person_section(desc, "Engineering Lead")),
                "ux": humanize_mentions(
                    person_section(desc, "UX Lead") or person_section(desc, "UXD Lead")
                ),
            },
            "risks": section(desc, "Elevated Risks & Issues"),
        },
        "generated": generated.isoformat(),
        "baseline_date": baseline.isoformat(),
        "capabilities": caps,
        "signals": compute_signals(caps, generated),
    }
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(args.out)


if __name__ == "__main__":
    main()
