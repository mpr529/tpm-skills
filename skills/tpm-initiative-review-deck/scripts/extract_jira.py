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
  jira_base_url the Jira host taken from the initiative's `self` URL, or null
  initiative    key, title, status, rag, assignee, status_update, leads, risks
  capabilities  one per L2 in Jira link order (key, name, status, rag, em, pm, roles, eap, ga,
                update, status_update, blockers, risks, shared, moves). eap and ga are the Jira fields, else a
                day in the description section of the same name. roles is a list of
                {role, name} in the order PM, EM, Eng, UX, TPM; unknown roles are left out. co is the Customer
                Zero date from the description: ISO date, `YYYY-Qn`, `N/A`, `TBD` or null.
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
# Display names the Jira changelog uses for the fields whose moves we report. Override with
# --fields (keys eap_name, ga_name, rag_names, status_name) if a site names them differently.
DEFAULT_CHANGELOG_NAMES = {
    "eap_name": "EAP Date",
    "ga_name": "GA Date",
    "rag_names": ["Program Status", "Program Status RAG"],
    "status_name": "status",
}
ROLE_ORDER = ["PM", "EM", "Eng", "UX", "TPM"]
LOAD_ROLES = ["EM", "Eng", "UX"]
EMPTY_SECTION = {"", "-", "none", "n/a", "na", "tbd", "tbh", "none recorded", "none recorded."}
STALE_DAYS = 14
DEFAULT_BASELINE_DAYS = 14
ISO_DATE_LEN = 10
TWO_DIGIT_YEAR_LIMIT = 100
CENTURY_2000 = 2000
FREE_TEXT_DATE_MAX_CHARS = 24
MONTHS_PER_QUARTER = 3
EXIT_BAD_INPUT = 2
EXIT_MISSING_INPUT = 3
OPEN_DONE = {"Done", "Closed"}


def jira_base_url(issue):
    """The scheme and host of an issue's `self` URL, so slides can link keys without a hardcoded host."""
    m = re.match(r"(https?://[^/\s]+)/", (issue or {}).get("self") or "")
    return m.group(1) if m else None


def fail(code, msg):
    print(f"extract_jira: {msg}", file=sys.stderr)
    sys.exit(code)


def parse_iso(value):
    if not value:
        return None
    return datetime.strptime(value[:ISO_DATE_LEN], "%Y-%m-%d").date()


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
    month, day, year = (int(part) for part in m.groups())
    if year < TWO_DIGIT_YEAR_LIMIT:
        year += CENTURY_2000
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


def section_text(description, name):
    """The raw text under `h2. <name>` (trailing text allowed) or a `{panel:title=<name>}` block."""
    desc = description or ""
    m = re.search(r"h2\.\s*" + re.escape(name) + r"[^\n]*(.*?)(?=\nh2\.|\Z)", desc, re.S | re.I)
    if m:
        return m.group(1)
    m = re.search(r"\{panel:title=" + re.escape(name) + r"[^}]*\}(.*?)\{panel\}", desc, re.S | re.I)
    return m.group(1) if m else ""


def section(description, name):
    return clean_section(section_text(description, name))


def humanize_mentions(text):
    """Turn `[~first.last]` mentions into `First Last`; other text is left as written."""
    if not text:
        return text

    def one(m):
        parts = [p for p in re.split(r"[._]+", m.group(1).strip()) if p]
        return " ".join(p[:1].upper() + p[1:] for p in parts)

    return re.sub(r"\[~([^\]]+)\]", one, text)


def person_section(description, *names):
    """Leads sit under a heading as `h2. Product Manager` then the name on the next line.

    Pass several heading names to accept more than one; the first one that has a value wins.
    """
    desc = description or ""
    for name in names:
        m = re.search(r"h2\.\s*" + re.escape(name) + r"\s*\n+\s*([^\n]+)", desc, re.I)
        if m and not re.match(r"h\d\.", m.group(1).strip()):
            return m.group(1).strip()
    return None


def person_names(description, *headings):
    """Names under any of the headings. Placeholders are dropped; `[~user]` mentions become names."""
    names = []
    for heading in headings:
        raw = person_section(description, heading)
        if (raw or "").strip().lower() in EMPTY_SECTION:
            continue
        for part in re.split(r"\s*(?:/|,|;|&| and )\s*", raw or ""):
            part = (humanize_mentions(part) or "").strip()
            if part.lower() not in EMPTY_SECTION and part not in names:
                names.append(part)
    return names


def build_roles(f, ids, desc):
    """Who is on a capability. Jira fields win; description headings fill the gaps.

    The TPM is the assignee; the `TPM Lead` section is read only when the ticket has none.
    """
    pm = display(f.get(ids["pm"])) or next(iter(person_names(desc, "Product Manager")), None)
    ux = [display(f.get(ids[k])) for k in ("ux_designer", "ux_researcher")]
    ux = [n for n in ux if n] or person_names(desc, "UXD Lead", "UXR Lead", "UX Designer")
    ux = list(dict.fromkeys(ux))
    eng = person_names(desc, "Engineering Lead")
    tpm = display(f.get("assignee")) or next(iter(person_names(desc, "TPM Lead")), None)
    found = {
        "PM": pm,
        "EM": display(f.get(ids["em"])),
        "Eng": " / ".join(eng) or None,
        "UX": " / ".join(ux) or None,
        "TPM": tpm,
    }
    return [{"role": r, "name": found[r]} for r in ROLE_ORDER if found[r]]


# Headings the current L1 and L2 templates replaced: (retired, current, role it filled).
RETIRED_HEADINGS = {
    "L1": [
        ("PMO Lead", "TPM Lead", "pmo"),
        ("UX Lead", "UXD Lead", "ux"),
        ("Product Manager", "Product Lead", "product"),
    ],
    "L2": [
        ("PMO Lead", "TPM Lead", "TPM"),
        ("UX Lead", "UXD Lead", "UX"),
        ("Product Lead", "Product Manager", "PM"),
    ],
}


def retired_heading_warnings(key, desc, level, filled):
    """A warning for each retired heading that has a name while its role came out blank.

    `filled` is the set of roles that have a value. The retired heading is not read, so the
    TPM has to rename it for the name to reach the deck.
    """
    warnings = []
    for old, new, role in RETIRED_HEADINGS[level]:
        if role not in filled and person_names(desc, old):
            warnings.append(
                f"{key} has a name under the retired `{old}` heading, which is not read; "
                f"rename it to `{new}` in Jira"
            )
    return warnings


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
            fail(EXIT_BAD_INPUT, f"cannot read {path}: {e}")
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


def moves_since(issue, baseline, names=None, seen=None):
    """Date, RAG and status changes recorded after the baseline."""
    names = names or DEFAULT_CHANGELOG_NAMES
    date_names = (names["eap_name"], names["ga_name"])
    out = []
    for history in (issue.get("changelog") or {}).get("histories", []):
        when = history["created"][:ISO_DATE_LEN]
        if when < baseline.isoformat():
            continue
        for item in history["items"]:
            name = item.get("field")
            if seen is not None:
                seen["items"] += 1
                if name in date_names or name in names["rag_names"] or name == names["status_name"]:
                    seen["matched"] += 1
                elif re.search(r"date|status|rag|health", name or "", re.I):
                    seen["suspect"] += 1
            if name in date_names:
                out.append(
                    {
                        "date": when,
                        "field": name,
                        "from": parse_changelog_date(item.get("fromString")),
                        "to": parse_changelog_date(item.get("toString")),
                    }
                )
            elif name in names["rag_names"] or name == names["status_name"]:
                out.append(
                    {
                        "date": when,
                        "field": "RAG" if name != names["status_name"] else "Status",
                        "from": item.get("fromString"),
                        "to": item.get("toString"),
                    }
                )
    return out


def customer_zero(description):
    """Customer Zero (CO) date from its description heading, normalised.

    Returns an ISO date, a quarter such as `2026-Q4`, short free text, or None when the section
    is blank or still the unfilled template placeholder. `N/A` and `TBD` are kept as written so the
    deck can tell "not applicable" from "not yet set".
    """
    m = re.search(
        r"(?:h\d\.\s*|\*)Customer Zero(?: Date)?\*?[^\n]*\n+\s*([^\n]+)", description or "", re.I
    )
    raw = re.sub(r"[*_]", "", m.group(1)).strip() if m else ""
    if not raw or raw.startswith("[") or re.match(r"h\d\.", raw):
        return None
    word = raw.lower().rstrip(".")
    if word in ("n/a", "na", "none", "none recorded", "-"):
        return "N/A"
    if word in ("tbd", "tbh"):
        return "TBD"
    iso = re.match(r"(\d{4})-(\d{2})-(\d{2})\b", raw)
    if iso:
        return iso.group(0)
    mdy = re.match(r"(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})\b", raw)
    if mdy:
        mo, dy, yr = (int(x) for x in mdy.groups())
        try:
            return date(yr + CENTURY_2000 if yr < TWO_DIGIT_YEAR_LIMIT else yr, mo, dy).isoformat()
        except ValueError:
            return None
    q = re.match(r"(\d{4})\s*-?\s*Q([1-4])\b", raw, re.I) or None
    if q:
        return f"{q.group(1)}-Q{q.group(2)}"
    q = re.match(r"Q([1-4])\s*-?\s*(\d{4})\b", raw, re.I)
    if q:
        return f"{q.group(2)}-Q{q.group(1)}"
    return raw[:FREE_TEXT_DATE_MAX_CHARS]


MONTHS = {
    name: i + 1
    for i, names in enumerate(
        [
            ("jan", "january"),
            ("feb", "february"),
            ("mar", "march"),
            ("apr", "april"),
            ("may",),
            ("jun", "june"),
            ("jul", "july"),
            ("aug", "august"),
            ("sep", "sept", "september"),
            ("oct", "october"),
            ("nov", "november"),
            ("dec", "december"),
        ]
    )
    for name in names
}


# Any full date in a line, used to spot a line that holds more than one.
ANY_DATE = re.compile(
    r"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}"
)
# Jira strikethrough, `-old text-`, bounded by spaces or the line ends.
STRUCK = re.compile(r"(?<!\S)-(?=\S)[^\n]*?(?<=\S)-(?!\S)")


def milestone_from_description(description, heading):
    """An EAP or GA date written in its description section, as an ISO date, else None.

    Read when the Jira field is empty, from the heading line (`h2. EAP Date: 2026-11-15`), then
    the heading section or a panel of that name; the first line that starts with a date wins, and
    text after the date (`2026-11-15 (moved from Oct)`) is ignored. Struck-through text
    (`-2026-10-01- 2026-11-15`) is dropped first. A line that still holds two dates, such as
    `2026-10-01 (slipped to 2026-11-15)`, is skipped rather than guessing which one is current.
    Takes `2026-11-15`, `11/15/2026` and `Nov 15, 2026`. A quarter, Yes, No, TBD, a month with no
    day, or a day with no year is not a full date, so it returns None rather than guessing the year.
    """
    desc = description or ""
    tail = re.search(r"h2\.\s*" + re.escape(heading) + r"[ \t]*[:\-–—]?([^\n]*)", desc, re.I)
    lines = [tail.group(1)] if tail else []
    for line in lines + section_text(desc, heading).splitlines():
        text = re.sub(r"^\s*[-•]\s+", "", line)
        text = STRUCK.sub("", re.sub(r"[*_]", "", text)).strip().rstrip(".")
        if len(ANY_DATE.findall(text)) > 1:
            continue
        iso = date_from_text(text)
        if iso:
            return iso
    return None


def date_from_text(raw):
    """A full date at the start of `raw`, as ISO, else None. Text after the date is ignored."""
    try:
        iso = re.match(r"(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)", raw)
        if iso:
            return date(*(int(x) for x in iso.groups())).isoformat()
        mdy = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})(?!\d)", raw)
        if mdy:
            mo, dy, yr = (int(x) for x in mdy.groups())
            return date(yr, mo, dy).isoformat()
        named = re.match(r"([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)", raw)
        if named and named.group(1).lower() in MONTHS:
            month_name, day, year = named.groups()
            return date(int(year), MONTHS[month_name.lower()], int(day)).isoformat()
    except ValueError:
        return None
    return None


def date_field(fields, fid):
    """A Jira date field as an ISO date, or None when it is empty, not text, or not a date."""
    value = field_value(fields, fid)
    if not isinstance(value, str):
        return None
    try:
        return parse_iso(value.strip()).isoformat() if value.strip() else None
    except ValueError:
        return None


GROUPS_HEADING = "Review Deck Groups"
MAX_GROUPS = 6
MAX_GROUP_HEADING = 40
MAX_GROUP_DESCRIPTION = 120
MAX_GROUP_LINE_PARTS = 3
RESERVED_GROUP = "Other"
LABEL_RE = re.compile(r"^[^\s|]+$")
GROUPS_SECTION_RE = re.compile(
    r"h[1-6]\.\s*" + re.escape(GROUPS_HEADING) + r"[^\n]*(.*?)(?=\nh[1-6]\.|\Z)", re.S | re.I
)
GROUPS_PANEL_RE = re.compile(
    r"\{panel:title=" + re.escape(GROUPS_HEADING) + r"[^}]*\}(.*?)\{panel\}", re.S | re.I
)


def groups_section(description):
    """The text under a Review Deck Groups heading (any level, h1. to h6.) or panel, or None."""
    desc = description or ""
    m = GROUPS_SECTION_RE.search(desc) or GROUPS_PANEL_RE.search(desc)
    return m.group(1) if m else None


def capped(text, limit, what, warnings):
    if len(text) <= limit:
        return text
    warnings.append(
        f"`{GROUPS_HEADING}` {what} is {len(text)} characters; shortened to {limit}: {text}"
    )
    return text[: limit - 1].rstrip() + "…"


def review_groups(description, caps):
    """Groups the L1 opts into under a Review Deck Groups heading or panel, or None without one.

    Each bullet is `<jira label> | <heading> | <one-line description>`; the description is optional.
    An L2 joins the first listed group whose label it carries. Returns (groups, warnings).
    """
    section = groups_section(description)
    if section is None:
        if re.search(re.escape(GROUPS_HEADING), description or "", re.I):
            return None, [
                f"the L1 mentions {GROUPS_HEADING} but not as a heading (`h2. {GROUPS_HEADING}`) "
                "or panel, so the deck is not grouped"
            ]
        return None, []
    warnings, groups, seen, seen_headings = [], [], set(), set()
    for raw in section.splitlines():
        line = re.sub(r"^\s*[*\-•#]+\s*", "", raw).strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split("|")]
        label = parts[0]
        heading = parts[1] if len(parts) > 1 else ""
        if not LABEL_RE.match(label) or not heading or len(parts) > MAX_GROUP_LINE_PARTS:
            warnings.append(
                f"`{GROUPS_HEADING}` line not read (write `* <label> | <heading> | <description>`): {line}"
            )
            continue
        if label.lower() in seen:
            warnings.append(f"`{GROUPS_HEADING}` lists the label {label} twice; the first is used")
            continue
        heading = capped(heading, MAX_GROUP_HEADING, f"heading for {label}", warnings)
        if heading.lower() == RESERVED_GROUP.lower():
            warnings.append(
                f"`{GROUPS_HEADING}` heading {heading!r} for {label} is reserved for L2s with no "
                "group label; the line is not read"
            )
            continue
        if heading.lower() in seen_headings:
            warnings.append(
                f"`{GROUPS_HEADING}` uses the heading {heading!r} twice; the line for {label} is not read"
            )
            continue
        if len(groups) == MAX_GROUPS:
            warnings.append(
                f"`{GROUPS_HEADING}` has more than {MAX_GROUPS} groups; {label} and later lines are not read"
            )
            break
        seen.add(label.lower())
        seen_headings.add(heading.lower())
        description_text = parts[2] if len(parts) > 2 else ""
        groups.append(
            {
                "jira_label": label,
                "label": heading,
                "description": capped(
                    description_text, MAX_GROUP_DESCRIPTION, f"description for {label}", warnings
                ),
                "keys": [],
            }
        )
    if not groups:
        warnings.append(f"`{GROUPS_HEADING}` has no readable lines; the deck is not grouped")
        return None, warnings
    if caps and all(cap.get("labels") is None for cap in caps):
        warnings.append(
            "no L2 in the input has a `labels` field, so no L2 can join a group; "
            "fetch the issues again with `labels` in the fields"
        )
        return groups, warnings
    for cap in caps:
        own = {lab.lower() for lab in cap.get("labels") or []}
        hits = [g for g in groups if g["jira_label"].lower() in own]
        if not hits:
            continue
        hits[0]["keys"].append(cap["key"])
        if len(hits) > 1:
            warnings.append(
                f"{cap['key']} carries labels for more than one group "
                f"({', '.join(g['jira_label'] for g in hits)}); it shows under {hits[0]['label']}"
            )
    for g in groups:
        if not g["keys"]:
            warnings.append(f"no L2 carries the label {g['jira_label']}, so {g['label']} is empty")
    return groups, warnings


def build_capability(issue, ids, baseline, names=None, seen=None):
    f = issue["fields"]
    update_text = (field_value(f, ids["status_update"]) or "").strip()
    desc = f.get("description")
    return {
        "key": issue["key"],
        "name": f["summary"].strip(),
        "status": f["status"]["name"],
        "rag": field_value(f, ids["rag"]),
        "labels": (
            [lab for lab in f["labels"] if isinstance(lab, str)]
            if isinstance(f.get("labels"), list)
            else None
        ),
        "em": display(f.get(ids["em"])),
        "pm": display(f.get(ids["pm"])),
        "roles": build_roles(f, ids, desc),
        "assignee": display(f.get("assignee")),
        "co": customer_zero(desc),
        "eap": date_field(f, ids["eap"]) or milestone_from_description(desc, "EAP Date"),
        "ga": date_field(f, ids["ga"]) or milestone_from_description(desc, "GA Date"),
        "update": status_update_date(update_text),
        "status_update": update_text,
        "blockers": section(desc, "Blockers"),
        "risks": section(desc, "Elevated Risks"),
        "shared": [
            link["outwardIssue"]["key"]
            for link in f.get("issuelinks", [])
            if link.get("type", {}).get("name") == "Contents" and "outwardIssue" in link
        ],
        "moves": moves_since(issue, baseline, names, seen),
    }


def quarter(iso):
    d = parse_iso(iso)
    return f"{d.year} Q{(d.month - 1) // MONTHS_PER_QUARTER + 1}" if d else None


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
        fail(EXIT_BAD_INPUT, "--generated and --prior-date must be YYYY-MM-DD")
    baseline = prior or (generated - timedelta(days=DEFAULT_BASELINE_DAYS))
    ids = dict(DEFAULT_FIELDS)
    if args.fields:
        try:
            with open(args.fields, encoding="utf-8") as fh:
                overrides = json.load(fh)
        except (OSError, json.JSONDecodeError) as e:
            fail(EXIT_BAD_INPUT, f"cannot read --fields: {e}")
        known = set(DEFAULT_FIELDS) | set(DEFAULT_CHANGELOG_NAMES)
        unknown = sorted(set(overrides) - known) if isinstance(overrides, dict) else []
        if not isinstance(overrides, dict) or unknown:
            fail(
                2,
                f"--fields keys not recognized: {unknown or 'the file must be a JSON object'}; "
                f"known keys: {sorted(known)}",
            )
        ids.update(overrides)

    issues = load_issues(args.results)
    initiative = issues.get(args.initiative_key)
    if not initiative:
        fail(
            EXIT_MISSING_INPUT,
            f"{args.initiative_key} is not in the inputs; fetch it with jira_batch_get_issues",
        )
    kind = initiative["fields"].get("issuetype", {}).get("name")
    if kind != "Initiative":
        fail(EXIT_BAD_INPUT, f"{args.initiative_key} is a {kind}, not an Initiative")

    keys = l2_keys(initiative)
    missing = [k for k in keys if k not in issues]
    if missing:
        fail(
            EXIT_MISSING_INPUT,
            "L2 epics missing from the inputs; fetch with expand=changelog: " + " ".join(missing),
        )

    f = initiative["fields"]
    desc = f.get("description")
    names = dict(DEFAULT_CHANGELOG_NAMES)
    names.update({k: v for k, v in ids.items() if k in DEFAULT_CHANGELOG_NAMES})
    if isinstance(names["rag_names"], str):
        names["rag_names"] = [names["rag_names"]]
    seen = {"items": 0, "matched": 0, "suspect": 0}
    caps = [build_capability(issues[k], ids, baseline, names, seen) for k in keys]
    leads = {
        "pmo": display(f.get("assignee")) or humanize_mentions(person_section(desc, "TPM Lead")),
        "product": humanize_mentions(person_section(desc, "Product Lead")),
        "engineering": humanize_mentions(person_section(desc, "Engineering Lead")),
        "ux": humanize_mentions(person_section(desc, "UXD Lead")),
    }
    retired = retired_heading_warnings(
        initiative["key"], desc, "L1", {k for k, v in leads.items() if v}
    )
    for cap in caps:
        retired += retired_heading_warnings(
            cap["key"],
            issues[cap["key"]]["fields"].get("description"),
            "L2",
            {r["role"] for r in cap["roles"]},
        )
    groups, group_warnings = review_groups(desc, caps)
    retired += group_warnings
    for line in dict.fromkeys(retired):
        print(f"extract_jira: warning: {line}", file=sys.stderr)
    if seen["suspect"] and not seen["matched"]:
        print(
            "extract_jira: warning: changelog entries since the baseline look like date, health or status fields but match none of the "
            "field names for EAP, GA, health or status; moves may be missing. Pass the display "
            "names with --fields (eap_name, ga_name, rag_names, status_name).",
            file=sys.stderr,
        )
    out = {
        "initiative": {
            "key": initiative["key"],
            "title": f["summary"].strip(),
            "status": f["status"]["name"],
            "rag": field_value(f, ids["rag"]),
            "assignee": display(f.get("assignee")),
            "status_update": (field_value(f, ids["status_update"]) or "").strip(),
            "leads": leads,
            "risks": section(desc, "Elevated Risks & Issues"),
        },
        "jira_base_url": jira_base_url(initiative),
        "generated": generated.isoformat(),
        "baseline_date": baseline.isoformat(),
        "capabilities": caps,
        "groups": groups,
        "signals": compute_signals(caps, generated),
    }
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(args.out)


if __name__ == "__main__":
    main()
