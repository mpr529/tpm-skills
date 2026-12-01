#!/usr/bin/env python3
"""Pick the Heads Up risks that belong in an initiative review deck.

Heads Up is the Initiative Risk Ledger. Its Risks and Ledgers tabs are read through the Sheets
MCP (`get_values`, whole tab by name) and saved unchanged; this script only selects and ranks.

Input: the Ledgers tab and the Risks tab, each as the `get_values` result (an object with a
`values` list, with or without a `content` wrapper) or a bare list of rows. Row 1 is the header.
A tab read in blocks is passed as several files after one `--risks` (or `--ledgers`): the first
has the header; later blocks may repeat it or leave it out. Dates must be ISO 8601 (exit 2 if not).

What it keeps, using the same rules as tpm-heads-up-read:
  - risks of this L1 (`l1_key`) that are not Closed and not soft-deleted
  - on a ledger that is not Archived
  - the L1 view: the initiative's own risks plus its open L2 risks raised to L1
  - by capability: every other open risk, per L2, for the capability health slides
Order is the app's: Materialized, then Raised to L1, then Priority (High, Medium, Low,
Unrated), then `last_updated` oldest first.

Output (--out): JSON with `enrolled`, `l1_link`, `counts`, `l1_view` (shown risks, `l1_more` for
the rest) and `by_l2` (`open`, `high`, `raised`, `link`) and `open_risks` (every kept
risk in brief, so findings drawn from Jira can be matched to a ledger risk). When the L1 has no
non-archived L1 row on the Ledgers tab, `enrolled` is false and nothing else is selected.

Exit codes: 0 written, 2 bad input.

Usage: heads_up.py --l1-key TPMO-1 --app-url URL --ledgers ledgers.json
                   --risks risks.json [more.json ...] [--today YYYY-MM-DD] --out heads_up.json
"""

import argparse
import datetime
import json
import re
import sys

MAX_L1_SHOWN = 5
NEXT_STEP_MAX = 100
TITLE_MAX = 90
PRIORITY = {
    "Critical": {
        "Unlikely": "Medium",
        "Possible": "High",
        "Likely": "High",
        "Almost certain": "High",
    },
    "Major": {
        "Unlikely": "Low",
        "Possible": "Medium",
        "Likely": "High",
        "Almost certain": "High",
    },
    "Moderate": {
        "Unlikely": "Low",
        "Possible": "Low",
        "Likely": "Medium",
        "Almost certain": "Medium",
    },
    "Minor": {"Unlikely": "Low", "Possible": "Low", "Likely": "Low", "Almost certain": "Low"},
}
RANK_UNRATED = 3
PRIORITY_RANK = {"High": 0, "Medium": 1, "Low": 2, "Unrated": RANK_UNRATED}
STALE_DAYS_HIGH = 7
STALE_DAYS_MEDIUM = 14
STALE_DAYS_LOW = 30
STALE_DAYS_UNRATED = 7
STALE_DAYS = {
    "High": STALE_DAYS_HIGH,
    "Medium": STALE_DAYS_MEDIUM,
    "Low": STALE_DAYS_LOW,
    "Unrated": STALE_DAYS_UNRATED,
}
# America/Chicago without a tz database: CST is UTC-6, CDT is UTC-5, and since 2007 daylight time
# runs from 2:00 local on the second Sunday in March to 2:00 local on the first Sunday in November.
CST_OFFSET = datetime.timedelta(hours=-6)
CDT_OFFSET = datetime.timedelta(hours=-5)
DST_START_MONTH = 3
DST_END_MONTH = 11
DST_CHANGE_HOUR = 2
DAYS_PER_WEEK = 7
SUNDAY = 6
EXIT_BAD_INPUT = 2


def fail(code, msg):
    print(f"heads_up: {msg}", file=sys.stderr)
    sys.exit(code)


def read_values(path, what):
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        fail(EXIT_BAD_INPUT, f"cannot read {what} {path}: {e}")
    if isinstance(data, dict):
        data = data.get("content", data)
        data = data.get("values") if isinstance(data, dict) else data
    if not isinstance(data, list) or not data or not isinstance(data[0], list):
        fail(
            EXIT_BAD_INPUT,
            f"{what} must be a get_values result: a `values` list with a header row first",
        )
    return data


def load_rows(paths, what):
    """Rows of one tab as dicts. Several files are blocks of one tab: the first has the header,
    later blocks may repeat it or leave it out."""
    header = None
    rows = []
    for path in paths:
        data = read_values(path, what)
        if header is None:
            header = [str(h).strip() for h in data[0]]
            data = data[1:]
        elif [str(h).strip() for h in data[0]] == header:
            data = data[1:]
        for row in data:
            if row:
                rows.append({h: (row[i] if i < len(row) else "") for i, h in enumerate(header)})
    return rows


def require_columns(rows, columns, what):
    if rows and not set(columns) <= set(rows[0]):
        fail(EXIT_BAD_INPUT, f"{what} is missing columns: {sorted(set(columns) - set(rows[0]))}")


def priority_of(risk):
    return PRIORITY.get(risk.get("severity", ""), {}).get(risk.get("likelihood", ""), "Unrated")


def _nth_sunday(year, month, nth):
    first = datetime.date(year, month, 1)
    return first + datetime.timedelta(
        days=(SUNDAY - first.weekday()) % DAYS_PER_WEEK + DAYS_PER_WEEK * (nth - 1)
    )


def chicago_offset(utc):
    """America/Chicago's UTC offset at the aware UTC datetime `utc` (CDT in summer, else CST)."""
    change = datetime.time(DST_CHANGE_HOUR, tzinfo=datetime.timezone.utc)
    starts = datetime.datetime.combine(_nth_sunday(utc.year, DST_START_MONTH, 2), change)
    ends = datetime.datetime.combine(_nth_sunday(utc.year, DST_END_MONTH, 1), change)
    # 2:00 local is 08:00 UTC in March (still CST) and 07:00 UTC in November (still CDT).
    return CDT_OFFSET if starts - CST_OFFSET <= utc < ends - CDT_OFFSET else CST_OFFSET


def chicago_date_of(utc):
    utc = utc.astimezone(datetime.timezone.utc)
    return (utc + chicago_offset(utc)).date()


def chicago_date(timestamp):
    """The calendar date of a timestamp in America/Chicago; a timestamp with no offset is UTC."""
    try:
        stamp = datetime.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=datetime.timezone.utc)
    return chicago_date_of(stamp)


def trim(text, limit):
    one = re.sub(r"\s+", " ", str(text or "")).strip()
    return one if len(one) <= limit else one[: limit - 1].rstrip() + "…"


def order_key(risk):
    return (
        not risk["materialized"],
        not risk["raised"],
        PRIORITY_RANK[risk["priority"]],
        risk["last_updated"],
    )


def shape(raw, app_url, today, l1_key):
    prio = priority_of(raw)
    updated = chicago_date(raw.get("last_updated", ""))
    if updated is None:
        fail(
            2,
            f"{raw['risk_id']} has last_updated {raw.get('last_updated')!r}, which is not an "
            "ISO 8601 timestamp such as 2026-11-17T16:09:25.736Z; read the tab with its "
            "values unformatted",
        )
    stale = (today - updated).days > STALE_DAYS[prio]
    is_l1 = raw["tracker_key"] == l1_key
    return {
        "id": raw["risk_id"],
        "key": raw["tracker_key"],
        "title": trim(raw.get("title"), TITLE_MAX),
        "status": raw.get("status", ""),
        "priority": prio,
        "materialized": raw.get("materialized") == "TRUE",
        "raised": raw.get("raised_to_l1") == "TRUE" and not is_l1,
        "next_step": trim(raw.get("next_step_or_outcome"), NEXT_STEP_MAX),
        "update_due": stale,
        "last_updated": raw.get("last_updated", ""),
        "link": f"{app_url}?risk={raw['risk_id']}",
    }


def select(ledgers, risks, l1_key, app_url, today):
    own = [r for r in ledgers if r.get("ledger_key") == l1_key and r.get("ledger_type") == "L1"]
    enrolled = any(r.get("link_state") != "Archived" for r in own)
    out = {
        "l1_key": l1_key,
        "enrolled": enrolled,
        "l1_link": f"{app_url}?l1={l1_key}",
        "counts": {"open": 0, "raised": 0, "materialized": 0, "high": 0},
        "l1_view": [],
        "l1_more": 0,
        "by_l2": {},
        "open_risks": [],
    }
    if not enrolled:
        return out
    live = {r["ledger_key"] for r in ledgers if r.get("link_state") != "Archived"}
    shaped = [
        shape(r, app_url, today, l1_key)
        for r in risks
        if r.get("l1_key") == l1_key
        and not r.get("deleted_on")
        and r.get("status") != "Closed"
        and r.get("tracker_key") in live
    ]
    shaped.sort(key=order_key)
    l1_view = [r for r in shaped if r["key"] == l1_key or r["raised"]]
    out["counts"] = {
        "open": len(shaped),
        "raised": sum(r["raised"] for r in shaped),
        "materialized": sum(r["materialized"] for r in shaped),
        "high": sum(r["priority"] == "High" for r in shaped),
    }
    out["open_risks"] = [
        {
            k: r[k]
            for k in ("id", "key", "title", "status", "priority", "raised", "update_due", "link")
        }
        for r in shaped
    ]
    out["l1_view"] = l1_view[:MAX_L1_SHOWN]
    out["l1_more"] = max(0, len(l1_view) - MAX_L1_SHOWN)
    for risk in shaped:
        if risk["key"] == l1_key:
            continue
        entry = out["by_l2"].setdefault(
            risk["key"],
            {"open": 0, "high": 0, "raised": 0, "link": f"{app_url}?l2={risk['key']}"},
        )
        entry["open"] += 1
        entry["high"] += risk["priority"] == "High"
        entry["raised"] += risk["raised"]
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--l1-key", required=True)
    ap.add_argument("--app-url", required=True, help="the Heads Up app URL, ending in /exec")
    ap.add_argument(
        "--ledgers", required=True, nargs="+", help="get_values result(s) for the Ledgers tab"
    )
    ap.add_argument("--risks", required=True, nargs="+", help="get_values result(s), Risks tab")
    ap.add_argument("--today", help="YYYY-MM-DD (default: today in America/Chicago)")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    if not re.fullmatch(r"[A-Z][A-Z0-9]*-\d+", args.l1_key):
        fail(EXIT_BAD_INPUT, f"--l1-key {args.l1_key!r} is not a Jira key")
    if not re.fullmatch(r"https://[^\s?#]+", args.app_url):
        fail(EXIT_BAD_INPUT, "--app-url must be an https URL without a query string")
    try:
        today = (
            datetime.date.fromisoformat(args.today)
            if args.today
            else chicago_date_of(datetime.datetime.now(datetime.timezone.utc))
        )
    except ValueError:
        fail(EXIT_BAD_INPUT, "--today must be YYYY-MM-DD")

    ledgers = load_rows(args.ledgers, "ledgers")
    risks = load_rows(args.risks, "risks")
    require_columns(ledgers, ["ledger_key", "ledger_type", "link_state"], "the Ledgers tab")
    require_columns(
        risks,
        [
            "risk_id",
            "tracker_key",
            "l1_key",
            "title",
            "severity",
            "likelihood",
            "next_step_or_outcome",
            "status",
            "materialized",
            "raised_to_l1",
            "last_updated",
            "deleted_on",
        ],
        "the Risks tab",
    )
    result = select(ledgers, risks, args.l1_key, args.app_url, today)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    c = result["counts"]
    if not result["enrolled"]:
        print(f"{args.l1_key} is not enrolled in Heads Up; no risks selected.")
    else:
        print(
            f"{args.l1_key}: {c['open']} open risk(s), {c['raised']} raised to L1, "
            f"{c['materialized']} materialized, {c['high']} High; "
            f"{len(result['l1_view'])} on the L1 view (+{result['l1_more']} more), "
            f"{len(result['by_l2'])} capability ledger(s) with risks."
        )
    print(args.out)


if __name__ == "__main__":
    main()
