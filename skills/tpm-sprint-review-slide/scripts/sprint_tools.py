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

DEFAULT_FIELDS = {"sprint": "customfield_12020", "epic": "customfield_13721", "points": "customfield_10214"}

# Jira Server serialises sprints as "Sprint@hash[key=value,...]" with keys in this order.
SPRINT_KEYS = ["activatedDate", "autoStartStop", "completeDate", "endDate", "goal", "id",
               "incompleteIssuesDestinationId", "name", "rapidViewId", "sequence", "startDate",
               "state", "synced"]


def load_issues(paths):
    issues = OrderedDict()
    for path in paths:
        with open(path) as fh:
            data = json.load(fh)
        rows = data.get("issues", []) if isinstance(data, dict) else data
        for row in rows:
            issues[row["key"]] = row
    return list(issues.values())


def parse_sprint(raw):
    if isinstance(raw, dict):  # Jira Cloud / newer MCPs return objects
        return {"id": str(raw.get("id")), "name": raw.get("name"), "state": (raw.get("state") or "").upper(),
                "board": str(raw.get("boardId") or raw.get("rapidViewId") or ""), "goal": raw.get("goal") or "",
                "start": raw.get("startDate"), "end": raw.get("endDate"), "complete": raw.get("completeDate")}
    body = raw[raw.find("[") + 1:raw.rfind("]")]
    found, pos = [], 0
    for key in SPRINT_KEYS:
        m = re.compile(rf"(?:^|,){key}=").search(body, pos)
        if m:
            found.append((key, m.start(), m.end()))
            pos = m.end()
    vals = {}
    for i, (key, _, start) in enumerate(found):
        end = found[i + 1][1] if i + 1 < len(found) else len(body)
        val = body[start:end]
        vals[key] = None if val == "<null>" else val
    return {"id": vals.get("id"), "name": vals.get("name"), "state": vals.get("state"),
            "board": vals.get("rapidViewId"), "goal": (vals.get("goal") or "").strip(),
            "start": vals.get("startDate"), "end": vals.get("endDate"), "complete": vals.get("completeDate")}


def cmd_sprints(paths, sprint_field):
    sprints = {}
    for issue in load_issues(paths):
        for raw in issue["fields"].get(sprint_field) or []:
            s = parse_sprint(raw)
            entry = sprints.setdefault(s["id"], {**s, "issues": 0})
            entry["issues"] += 1
    order = {"ACTIVE": 0, "CLOSED": 1, "FUTURE": 2}
    rows = sorted(sprints.values(), key=lambda s: (order.get(s["state"], 3), -(int(s["id"] or 0))))
    print(json.dumps(rows, indent=1))


def status_bucket(fields):
    cat = ((fields.get("status") or {}).get("statusCategory") or {}).get("key")
    return {"done": "done", "indeterminate": "in_progress"}.get(cat, "to_do")


def cmd_summarize(paths, epic_field, points_field):
    issues = load_issues(paths)
    by_key = {i["key"]: i for i in issues}
    groups = OrderedDict()
    for issue in issues:
        f = issue["fields"]
        itype = (f.get("issuetype") or {}).get("name", "")
        parent = (f.get("parent") or {}).get("key")
        if itype == "Epic":
            epic = issue["key"]
        elif f.get(epic_field):
            epic = f[epic_field]
        elif parent and parent in by_key:
            epic = by_key[parent]["fields"].get(epic_field) or f"parent:{parent}"
        elif parent:
            epic = f"parent:{parent}"
        else:
            epic = "no-epic"
        g = groups.setdefault(epic, {"epic": epic, "total": 0, "done": 0, "in_progress": 0, "to_do": 0,
                                     "points_total": 0.0, "points_done": 0.0, "pointed": 0, "tickets": []})
        bucket = status_bucket(f)
        pts = f.get(points_field)
        g["total"] += 1
        g[bucket] += 1
        if isinstance(pts, (int, float)):
            g["pointed"] += 1
            g["points_total"] += pts
            if bucket == "done":
                g["points_done"] += pts
        g["tickets"].append({"key": issue["key"], "type": itype, "status": (f.get("status") or {}).get("name"),
                             "bucket": bucket, "points": pts, "summary": (f.get("summary") or "")[:90]})
    rows = sorted(groups.values(), key=lambda g: -g["total"])
    print(json.dumps({"tickets": len(issues), "done": sum(g["done"] for g in rows), "epics": rows}, indent=1))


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
