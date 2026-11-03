#!/usr/bin/env python3
"""Parse Jira MCP search results for the tpm-sprint-review-slide skill.

  sprint_tools.py sprints  [--sprint-field ID] <result.json>...
      distinct sprints found in the Sprint field
  sprint_tools.py summarize [--epic-field ID] [--points-field ID] <result.json>...
      sprint tickets grouped by epic, with done counts

Each file is a saved jira_search_issues result ({"issues": [...]}) or a plain list of issues.
Field ids default to jira.atl.workiva.net's; pass the ids jira_get_fields returns on other sites.
"""

import argparse
import json
import re
import sys
from collections import OrderedDict

DEFAULT_FIELDS = {
    "sprint": "customfield_12020",
    "epic": "customfield_13721",
    "points": "customfield_10214",
}

# Jira Server serialises sprints as "Sprint@hash[key=value,...]" with keys in this order.
SPRINT_KEYS = [
    "activatedDate",
    "autoStartStop",
    "completeDate",
    "endDate",
    "goal",
    "id",
    "incompleteIssuesDestinationId",
    "name",
    "rapidViewId",
    "sequence",
    "startDate",
    "state",
    "synced",
]


def load_issues(paths):
    issues = OrderedDict()
    for path in paths:
        with open(path) as fh:
            data = json.load(fh)
        rows = data.get("issues", []) if isinstance(data, dict) else data
        for n, row in enumerate(rows):
            if (
                not isinstance(row, dict)
                or "key" not in row
                or not isinstance(row.get("fields"), dict)
            ):
                sys.exit(
                    f"sprint_tools: {path}: issue {n} has no key or fields; save the raw "
                    "jira_search_issues result"
                )
            issues[row["key"]] = row
    return list(issues.values())


def sprint_id(value):
    return None if value is None else str(value)


def parse_sprint(raw):
    if isinstance(raw, dict):  # Jira Cloud / newer MCPs return objects
        return {
            "id": sprint_id(raw.get("id")),
            "name": raw.get("name"),
            "state": (raw.get("state") or "").upper(),
            "board": str(raw.get("boardId") or raw.get("rapidViewId") or ""),
            "goal": raw.get("goal") or "",
            "start": raw.get("startDate"),
            "end": raw.get("endDate"),
            "complete": raw.get("completeDate"),
        }
    body = raw[raw.find("[") + 1 : raw.rfind("]")]
    # Keys up to the free-text goal are found left to right, and the keys after it right to
    # left, so a goal that contains ",id=" or ",name=" cannot be taken for a field boundary.
    split = SPRINT_KEYS.index("goal") + 1
    found, pos = [], 0
    for key in SPRINT_KEYS[:split]:
        m = re.compile(rf"(?:^|,){key}=").search(body, pos)
        if m:
            found.append((key, m.start(), m.end()))
            pos = m.end()
    tail, limit = [], len(body)
    for key in reversed(SPRINT_KEYS[split:]):
        start = body.rfind(f",{key}=", pos, limit)
        if start >= 0:
            tail.append((key, start, start + len(key) + 2))
            limit = start
    found += reversed(tail)
    vals = {}
    for i, (key, _, start) in enumerate(found):
        end = found[i + 1][1] if i + 1 < len(found) else len(body)
        val = body[start:end]
        vals[key] = None if val == "<null>" else val
    return {
        "id": vals.get("id"),
        "name": vals.get("name"),
        "state": vals.get("state"),
        "board": vals.get("rapidViewId"),
        "goal": (vals.get("goal") or "").strip(),
        "start": vals.get("startDate"),
        "end": vals.get("endDate"),
        "complete": vals.get("completeDate"),
    }


def cmd_sprints(paths, sprint_field):
    sprints = {}
    for issue in load_issues(paths):
        for raw in issue["fields"].get(sprint_field) or []:
            s = parse_sprint(raw)
            entry = sprints.setdefault(s["id"], {**s, "issues": 0})
            entry["issues"] += 1
    order = {"ACTIVE": 0, "CLOSED": 1, "FUTURE": 2}
    rows = sorted(sprints.values(), key=lambda s: (order.get(s["state"], 3), -numeric_id(s["id"])))
    print(json.dumps(rows, indent=1))


def numeric_id(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def is_epic(issue):
    return ((issue.get("fields") or {}).get("issuetype") or {}).get("name") == "Epic"


def status_bucket(fields):
    cat = ((fields.get("status") or {}).get("statusCategory") or {}).get("key")
    return {"done": "done", "indeterminate": "in_progress"}.get(cat, "to_do")


def epic_of(issue, by_key, epic_field):
    f = issue["fields"]
    if is_epic(issue):
        return issue["key"]
    if f.get(epic_field):
        return f[epic_field]
    parent = f.get("parent") or {}
    if not parent.get("key"):
        return "no-epic"
    # Jira Cloud and next-gen projects link a ticket to its epic through parent, not Epic Link.
    if is_epic(by_key.get(parent["key"]) or parent):
        return parent["key"]
    if parent["key"] in by_key:
        pf = by_key[parent["key"]]["fields"]
        if pf.get(epic_field):
            return pf[epic_field]
        grand = pf.get("parent") or {}
        if grand.get("key") and is_epic(by_key.get(grand["key"]) or grand):
            return grand["key"]
    return f"parent:{parent['key']}"


def cmd_summarize(paths, epic_field, points_field):
    issues = load_issues(paths)
    by_key = {i["key"]: i for i in issues}
    groups = OrderedDict()
    for issue in issues:
        f = issue["fields"]
        itype = (f.get("issuetype") or {}).get("name", "")
        epic = epic_of(issue, by_key, epic_field)
        g = groups.setdefault(
            epic,
            {
                "epic": epic,
                "total": 0,
                "done": 0,
                "in_progress": 0,
                "to_do": 0,
                "points_total": 0.0,
                "points_done": 0.0,
                "pointed": 0,
                "tickets": [],
            },
        )
        bucket = status_bucket(f)
        pts = f.get(points_field)
        g["total"] += 1
        g[bucket] += 1
        if isinstance(pts, (int, float)):
            g["pointed"] += 1
            g["points_total"] += pts
            if bucket == "done":
                g["points_done"] += pts
        g["tickets"].append(
            {
                "key": issue["key"],
                "type": itype,
                "status": (f.get("status") or {}).get("name"),
                "bucket": bucket,
                "points": pts,
                "summary": (f.get("summary") or "")[:90],
            }
        )
    rows = sorted(groups.values(), key=lambda g: -g["total"])
    print(
        json.dumps(
            {"tickets": len(issues), "done": sum(g["done"] for g in rows), "epics": rows}, indent=1
        )
    )


def main(argv=None):
    ap = argparse.ArgumentParser(description="Parse saved Jira search results for a sprint review.")
    ap.add_argument("command", choices=["sprints", "summarize"])
    ap.add_argument("files", nargs="+")
    ap.add_argument("--sprint-field", default=DEFAULT_FIELDS["sprint"])
    ap.add_argument("--epic-field", default=DEFAULT_FIELDS["epic"])
    ap.add_argument("--points-field", default=DEFAULT_FIELDS["points"])
    args = ap.parse_args(argv)
    if args.command == "sprints":
        cmd_sprints(args.files, args.sprint_field)
    else:
        cmd_summarize(args.files, args.epic_field, args.points_field)


if __name__ == "__main__":
    main()
