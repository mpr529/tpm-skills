#!/usr/bin/env python3
"""Pick out the cross-team asks that touch one initiative, and flag the ones that are slipping.

  extract_asks.py --extract extract.json --asks asks_tab.json [--pillar "Data Foundation"] \
      [--teams "Fact Repo,Data Modeling & Extensibility"] [--label df-ask] \
      [--jira RESULT.json ...] [--sheet-url URL] [--soon-days 45] [--out asks.json]
  extract_asks.py --extract extract.json --asks asks_tab.json [--pillar ...] --list-tickets

--asks is the Google Sheets `get_values` result for the `Asks` tab of the P&T Pillar to Pillar
Asks List, read by sheet name (an object whose `values` list starts with the header row).
Columns are found by header name. --extract is the output of extract_jira.py; it gives the
initiative key, its L2 keys and the generation date. Each --jira file is a `jira_batch_get_issues`
or `jira_search_issues` result for the dependency tickets and, with --label, for the issues
carrying that label.

--list-tickets prints {"keys": [...], "jql": "..."}: the dependency tickets to fetch and the JQL
for the label, then exits.

Direction comes from the pillar: an ask the initiative's pillar makes for one of its L2s is
"we need"; an ask made of the pillar that names one of its L2s, one of its L2s as the dependency
ticket, or one of the --teams is "asked of us". Flags are fixed rules (see FLAGS); a flag in
SLIPPING marks the ask as one the leads should bring a talking point for.

Exit codes: 2 bad input, 1 anything else.
"""

import argparse
import json
import re
import sys
from datetime import date, timedelta

FLAGS = {
    "NOT COMMITTED": "The list says the dependent pillar declined or deprioritized it.",
    "DEFERRED": "The list says it moved to a later quarter.",
    "FLAGGED": "The list says it is up for leadership review.",
    "PAST NEED-BY": (
        "The need-by date has passed, the ask is not Completed and its ticket is not Done."
    ),
    "NOT STARTED": "Committed, its ticket is still To Do, and the need-by date is close.",
    "NOT COMMITTED YET": "New, Needs Scoping or In Discussion, and the need-by date is close.",
    "RE-CONFIRM": "Previously Committed: the list asks for it to be confirmed again this cycle.",
    "DONE IN JIRA": "Its ticket is Done, but the list does not say Completed.",
    "NOT LINKED": "Committed, but there is no dependency ticket or the list says it is not linked.",
    "NO NEED-BY": "No need-by date on the list.",
    "OWNER UNCLEAR": "The list names another pillar, but Jira has the L2 under this initiative.",
    "NOT ON LIST": "Jira carries the ask label, but the asks list has no row for it.",
}
SLIPPING = [
    "NOT COMMITTED",
    "DEFERRED",
    "PAST NEED-BY",
    "FLAGGED",
    "NOT STARTED",
    "NOT COMMITTED YET",
    "RE-CONFIRM",
]
SKIP_STATUSES = {"not an ask - intra-pillar"}
# Bracketed, so the slide shows it as a yellow box for the leads and finalize leaves it in place.
NO_NEED_TEXT = "[Dependency not written on the list]"
OPEN_UNCOMMITTED = {"new", "needs scoping", "in discussion"}
PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
KEY_RE = re.compile(r"\b[A-Z][A-Z0-9]+-\d+\b")
QUARTER_RE = re.compile(r"q[1-4](?:\s+\d{4})?")
MONTH_NAMES = (
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
)
MONTH_ABBREV_LEN = 3
MONTHS = {}
for _number, _name in enumerate(MONTH_NAMES, start=1):
    MONTHS[_name] = _number
    MONTHS[_name[:MONTH_ABBREV_LEN]] = _number
MONTHS["sept"] = MONTHS["september"]
TWO_DIGIT_YEAR_LIMIT = 100
TWO_DIGIT_YEAR_PIVOT = 70
CENTURY_2000 = 2000
CENTURY_1900 = 1900
UNRANKED_PRIORITY = 3
DEFAULT_SOON_DAYS = 45

COLUMNS = {
    "quarter": ["quarter"],
    "status": ["ask status"],
    "asking_pillar": ["asking pillar"],
    "l1": ["initiative l1 jira key"],
    "l2": ["capability l2 jira key"],
    "l2_name": ["capability l2 name"],
    "need": ["dependency (what we need)", "dependency"],
    "why": ["why / impact", "why"],
    "need_by": ["need-by (date)", "need-by", "need by"],
    "priority": ["priority"],
    "team": ["dependent team"],
    "dependent_pillar": ["dependent pillar"],
    "product_lead": ["pillar product lead"],
    "ticket": ["dependency ticket (team l3 epic)", "dependency ticket"],
    "linked": ["linked in jira?", "linked in jira"],
}
REQUIRED = [
    "status",
    "asking_pillar",
    "l1",
    "l2",
    "need",
    "need_by",
    "team",
    "dependent_pillar",
    "ticket",
]


def fail(code, msg):
    print(f"extract_asks: {msg}", file=sys.stderr)
    sys.exit(code)


def norm(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def low(s):
    return norm(s).lower()


def load_json(path, label):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        fail(2, f"cannot read {label} file {path}: {e}")


def read_asks(path):
    payload = load_json(path, "--asks")
    values = payload.get("values") if isinstance(payload, dict) else payload
    if not isinstance(values, list) or not values or not isinstance(values[0], list):
        fail(2, f"--asks file {path} has no header row in `values`")
    header = [low(h) for h in values[0]]
    index = {}
    for field, names in COLUMNS.items():
        for name in names:
            if name in header:
                index[field] = header.index(name)
                break
    missing = [f for f in REQUIRED if f not in index]
    if missing:
        wanted = ", ".join(COLUMNS[f][0] for f in missing)
        fail(2, f"--asks tab is missing columns: {wanted}")
    rows = []
    for n, raw in enumerate(values[1:], start=2):
        row = {f: norm(raw[i]) if i < len(raw) else "" for f, i in index.items()}
        if any(row.values()):
            row["row"] = n
            rows.append(row)
    return rows


def ymd(year, month, day):
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_date(text):
    """ISO, US M/D/YYYY or M/D/YY, or 'Nov 15, 2026'. Anything else is not a date."""
    s = norm(text)
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        year, month, day = (int(part) for part in m.groups())
        return ymd(year, month, day)
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})", s)
    if m:
        month, day, raw_year = m.groups()
        year = int(raw_year)
        if year < TWO_DIGIT_YEAR_LIMIT:
            year += CENTURY_2000 if year < TWO_DIGIT_YEAR_PIVOT else CENTURY_1900
        return ymd(year, int(month), int(day))
    m = re.fullmatch(r"([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})", s)
    if m:
        month_name, day, year = m.groups()
        month = MONTHS.get(month_name.lower())
        if month:
            return ymd(int(year), month, int(day))
    return None


def need_by_warning(text, parsed):
    s = norm(text)
    if parsed or not s or low(s) == "asap" or QUARTER_RE.fullmatch(low(s)):
        return None
    return f"need-by {s!r} is not a date, so the date flags were not applied"


def require_day(text, label):
    try:
        return date.fromisoformat(norm(text))
    except ValueError:
        fail(2, f"{label} must be YYYY-MM-DD, got {text!r}")


def jira_issues(paths):
    """Map key -> {summary, status, done, labels, links} from batch-get or search results."""
    out = {}
    for path in paths or []:
        payload = load_json(path, "--jira")
        wrapped = isinstance(payload, list) and payload and isinstance(payload[0], dict)
        if wrapped and "text" in payload[0]:
            payload = json.loads(payload[0]["text"])
        items = []
        if isinstance(payload, dict):
            for r in payload.get("results", []) or []:
                if r.get("success") and r.get("data"):
                    items.append(r["data"])
            items += payload.get("issues", []) or []
        for issue in items:
            f = issue.get("fields") or {}
            status = f.get("status") or {}
            cat = (status.get("statusCategory") or {}).get("key", "")
            links = []
            for link in f.get("issuelinks") or []:
                other = link.get("outwardIssue") or link.get("inwardIssue") or {}
                if other.get("key"):
                    links.append(other["key"].upper())
            out[issue["key"].upper()] = {
                "summary": f.get("summary") or "",
                "status": status.get("name") or "",
                "done": cat == "done",
                "todo": cat == "new",
                "labels": [str(x) for x in (f.get("labels") or [])],
                "links": links,
            }
    return out


def ticket_key(text):
    m = KEY_RE.search(norm(text).upper())
    return m.group(0) if m else None


def team_parts(text):
    return {low(part) for part in re.split(r"[,/;]", text) if low(part)}


def classify(row, key, l2s, pillar, teams):
    """Return 'out', 'in' or None, and whether the dependent pillar disagrees with Jira."""
    l1 = row["l1"].upper()
    l2 = row["l2"].upper()
    ticket = ticket_key(row["ticket"])
    ours = l1 == key or l2 in l2s
    asking = low(row["asking_pillar"]) == pillar
    dependent = low(row["dependent_pillar"]) == pillar
    elsewhere = bool(low(row["dependent_pillar"])) and not dependent
    if asking and ours:
        return "out", False
    if ticket and (ticket in l2s or ticket == key):
        return "in", elsewhere
    if dependent and (l2 in l2s or team_parts(row["team"]) & teams):
        return "in", False
    if l2 in l2s and not asking:
        return "in", elsewhere
    return None, False


def ask_record(**over):
    ask = {
        "id": None,
        "row": None,
        "direction": "in",
        "quarter": "",
        "status": "–",
        "asking_pillar": "",
        "l1": "",
        "l2": "",
        "l2_name": "",
        "need": "",
        "need_missing": False,
        "why": "",
        "need_by": None,
        "need_by_text": None,
        "priority": "",
        "team": "",
        "dependent_pillar": "",
        "product_lead": "",
        "ticket": None,
        "ticket_status": None,
        "flags": [],
        "needs_point": False,
    }
    ask.update(over)
    return ask


def flags_for(row, need_by, ticket, issue, today, soon):
    status = low(row["status"])
    flags = []
    soon_due = need_by is not None and need_by <= today + timedelta(days=soon)
    done = bool(issue and issue["done"])
    if status == "not committed":
        flags.append("NOT COMMITTED")
    if status == "deferred":
        flags.append("DEFERRED")
    if status == "flagged":
        flags.append("FLAGGED")
    if need_by is not None and need_by < today and status != "completed" and not done:
        flags.append("PAST NEED-BY")
    elif status == "committed" and issue and issue["todo"] and soon_due:
        flags.append("NOT STARTED")
    if status in OPEN_UNCOMMITTED and soon_due:
        flags.append("NOT COMMITTED YET")
    if status == "previously committed":
        flags.append("RE-CONFIRM")
    if done and status != "completed":
        flags.append("DONE IN JIRA")
    if status == "committed" and (not ticket or low(row.get("linked", "")) == "no"):
        flags.append("NOT LINKED")
    if need_by is None and not norm(row["need_by"]) and status != "completed":
        flags.append("NO NEED-BY")
    return flags


def summarize(extract, rows, issues, pillar, teams, label, today, soon, sheet_url):
    key = extract["initiative"]["key"].upper()
    l2s = {c["key"].upper() for c in extract.get("capabilities", [])}
    pillar_l = low(pillar)
    teams_l = {low(t) for t in teams}
    asks = {"out": [], "in": []}
    completed = 0
    other_in = []
    warnings = []
    listed_tickets = set()
    for row in rows:
        status = low(row["status"])
        t = ticket_key(row["ticket"])
        if t:
            listed_tickets.add(t)
        if status in SKIP_STATUSES:
            continue
        if (
            pillar_l
            and low(row["asking_pillar"]) == pillar_l
            and low(row["dependent_pillar"]) == pillar_l
        ):
            continue
        direction, mismatch = classify(row, key, l2s, pillar_l, teams_l)
        if direction is None:
            if low(row["dependent_pillar"]) == pillar_l and status != "completed":
                other_in.append(row)
            continue
        if status == "completed":
            completed += 1
            continue
        need_by = parse_date(row["need_by"])
        warning = need_by_warning(row["need_by"], need_by)
        if warning:
            warnings.append(f"row {row['row']} {warning}")
        issue = issues.get(t) if t else None
        summary = issue["summary"] if issue else ""
        need = row["need"] or summary or NO_NEED_TEXT
        if not row["need"]:
            warnings.append(f"row {row['row']} has no Dependency text; the slide shows {need!r}")
        flags = flags_for(row, need_by, t, issue, today, soon)
        if mismatch:
            flags.append("OWNER UNCLEAR")
        asks[direction].append(
            ask_record(
                id=f"A{row['row']}",
                row=row["row"],
                direction=direction,
                quarter=row.get("quarter", ""),
                status=row["status"] or "–",
                asking_pillar=row["asking_pillar"],
                l1=row["l1"].upper(),
                l2=row["l2"].upper(),
                l2_name=row.get("l2_name", ""),
                need=need,
                need_missing=not row["need"] and not summary,
                why=row.get("why", ""),
                need_by=need_by.isoformat() if need_by else None,
                need_by_text=None if need_by else (row["need_by"] or None),
                priority=row.get("priority", ""),
                team=row["team"],
                dependent_pillar=row["dependent_pillar"],
                product_lead=row.get("product_lead", ""),
                ticket=t,
                ticket_status=issue["status"] if issue else None,
                flags=flags,
                needs_point=any(f in SLIPPING for f in flags),
            )
        )

    def order(a):
        first = min((SLIPPING.index(f) for f in a["flags"] if f in SLIPPING), default=len(SLIPPING))
        return (
            not a["needs_point"],
            first,
            a["need_by"] or "9999-12-31",
            PRIORITY_ORDER.get(low(a["priority"]), UNRANKED_PRIORITY),
            a["row"] or 0,
        )

    label_only = []
    if label:
        ours = l2s | {key}
        for k, issue in sorted(issues.items()):
            if label not in issue["labels"] or k in listed_tickets:
                continue
            linked = sorted(set(issue["links"]) & ours)
            if not linked:
                label_only.append(
                    {"key": k, "summary": issue["summary"], "status": issue["status"]}
                )
                continue
            asks["in"].append(
                ask_record(
                    id=k,
                    direction="in",
                    status="Not on list",
                    l2=linked[0],
                    need=issue["summary"] or NO_NEED_TEXT,
                    need_missing=not issue["summary"],
                    dependent_pillar=pillar,
                    ticket=k,
                    ticket_status=issue["status"],
                    flags=["NOT ON LIST"],
                )
            )
    for d in asks:
        asks[d].sort(key=order)
    every = asks["out"] + asks["in"]
    return {
        "source": "P&T Pillar to Pillar Asks List",
        "sheet_url": sheet_url,
        "read_on": today.isoformat(),
        "initiative_key": key,
        "pillar": pillar,
        "teams": sorted(teams),
        "label": label,
        "soon_days": soon,
        "outbound": asks["out"],
        "inbound": asks["in"],
        "counts": {
            "outbound": len(asks["out"]),
            "inbound": len(asks["in"]),
            "needs_point": sum(a["needs_point"] for a in every),
            "completed": completed,
            "other_inbound": len(other_in),
        },
        "other_inbound_teams": sorted({r["team"] for r in other_in if r["team"]}),
        "label_not_on_list": label_only,
        "flag_meanings": {f: FLAGS[f] for f in sorted({f for a in every for f in a["flags"]})},
        "warnings": warnings,
    }


def infer_pillar(rows, key):
    found = {
        norm(r["asking_pillar"])
        for r in rows
        if r["l1"].upper() == key and norm(r["asking_pillar"])
    }
    return found.pop() if len(found) == 1 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--extract", required=True)
    ap.add_argument("--asks", required=True)
    ap.add_argument("--pillar")
    ap.add_argument("--teams", default="")
    ap.add_argument("--label")
    ap.add_argument("--jira", nargs="*", default=[])
    ap.add_argument("--sheet-url")
    ap.add_argument("--soon-days", type=int, default=DEFAULT_SOON_DAYS)
    ap.add_argument("--today", help="YYYY-MM-DD; defaults to the extract's generation date")
    ap.add_argument("--list-tickets", action="store_true")
    ap.add_argument("--out", default="asks.json")
    args = ap.parse_args()

    extract = load_json(args.extract, "--extract")
    if not isinstance(extract, dict) or not (extract.get("initiative") or {}).get("key"):
        fail(2, "--extract must be the output of extract_jira.py")
    key = extract["initiative"]["key"].upper()
    rows = read_asks(args.asks)
    pillar = args.pillar or infer_pillar(rows, key)
    if not pillar:
        fail(2, f"cannot tell which pillar {key} is in from the list; pass --pillar")
    teams = [t.strip() for t in args.teams.split(",") if t.strip()]
    label = args.label.strip() if args.label else None
    if label and not re.fullmatch(r"[A-Za-z0-9_.\-]+", label):
        fail(2, "--label must be a single Jira label")

    if args.list_tickets:
        l2s = {c["key"].upper() for c in extract.get("capabilities", [])}
        keys = set()
        for r in rows:
            direction, _ = classify(r, key, l2s, low(pillar), {low(t) for t in teams})
            t = ticket_key(r["ticket"])
            if direction and t:
                keys.add(t)
        print(json.dumps({"keys": sorted(keys), "jql": f'labels = "{label}"' if label else None}))
        return

    raw_today = args.today or extract.get("generated") or date.today().isoformat()
    today = require_day(str(raw_today), "--today" if args.today else "generated")
    issues = jira_issues(args.jira)
    out = summarize(
        extract, rows, issues, pillar, teams, label, today, args.soon_days, args.sheet_url
    )
    for warning in out["warnings"]:
        print(f"extract_asks: warning: {warning}", file=sys.stderr)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(args.out)


if __name__ == "__main__":
    main()
