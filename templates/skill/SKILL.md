---
name: {{name}}
description: >-
  Triggers: "/{{name}}", "TODO". TODO: a third-person sentence ("Builds...").
  Not for: TODO the nearest sibling case (tpm-other-skill).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, todo]
  version: "1.0.0"
  updated: "{{date}}"
---

# {{name}}

Full human context, templates, and failure modes: [process-reference.md](references/process-reference.md).

TODO: if the skill adds other files under `references/`, name each one here, ideally as a link. SKILL.md is the only hub: reference files link back only to SKILL.md.

## Purpose

- TODO: what {{name}} produces, in one bullet.
- TODO: who it is for and when to run it.
- TODO: the extra trigger phrases and scope detail that do not fit in the description, which must stay between 50 and 150 characters (Triggers list, one sentence, `Not for:`). Keep built-in command words such as review, release or status out of the middle of a trigger phrase, and put any phrase you drop from the description here.

## Task detection

TODO: the requests that should run this skill, and the ones that should not.

## Prerequisites

- TODO: each input, access, or tool the skill needs before it starts, and what to ask the user for when one is missing.

## Instructions

1. TODO: first imperative step (for example, run a script, call a tool, or set an input). If the skill ships Python or shell scripts, say `run_script` here and define it as running a script through the host shell.
2. TODO: next step.

## Examples

**Example 1: TODO the most common request**

- Request: "TODO a realistic user message that runs this skill."
- Result: TODO what the skill does and outputs, in one or two sentences.

**Example 2: TODO a request that should hand off or stop**

- Request: "TODO a message that belongs to a sibling skill."
- Result: TODO the skill declines and names the sibling.

## Quality rules

- TODO: a pass/fail rule a reviewer can check.

## Troubleshooting

- TODO: a failure the skill can hit (a tool call that returns an error, invalid or empty data, an ambiguous request) and the exact recovery step, including what to validate before going on.

## Limitations

- TODO: what the skill never does, such as a write it leaves to a person or a source it does not read.
