# Message templates

Source: Tech PMO Release Communications Process Update (Google Doc, "Slack Message Templates"). Both messages are readable by **all audiences** (GTM and Tech), so keep them non-technical.

Keep the emoji headers and resource icons exactly as shown.

## Coming Soon

Send about 1 month before release. No exact date is needed; an approximate timeframe is enough.

```
Coming Soon 📅

[Feature Name]

Release Timing: This feature will be released in [approximately N weeks/months].
Overview: [1-2 sentences: what it is and why it matters]
Availability: [which customers or environments, with dates or target weeks]

Resources:
📄  Product Documentation: [Link]
🎥  Video Demo: [Link]

Questions & Feedback? [#channel]
```

## Release Announcement

Send on release of a customer-impacting feature. If a Coming Soon was sent for the same feature, post this as a reply in that thread.

```
Release Announcement 🎉

[Feature Name]

Status: Available Now / Rolling Out [date within 1 week]
Overview: [1-2 sentences: what it is and why it matters]
Availability: [which customers or environments]

Resources:
📄  Product Documentation: [Link]
🎥  Video Demo: [Link]  (for internal use)
📖  Support Article: [Link]

Questions & Feedback? [#channel]
```

## Optional line: How to find it

For UI changes where the source gives a click path, add after Overview:

```
How to find it: [shortest path to the feature, 1-3 sentences]
```

Omit it when the feature has no UI path.

## Posting channels

Post in the area's `-product-updates` channel: `#platform-tech-product-updates`, `#data-ai-product-updates`, `#grc-product-updates`, `#sus-product-updates`, or `#fr-product-updates`. Copy or forward to others when relevant.

Which channel to post in, and the separate "Questions & Feedback?" channel, are asked of the user every time; see [SKILL.md — Instructions](../SKILL.md#instructions).

## Filling the template

Read this before Step 4 of [SKILL.md](../SKILL.md#instructions).

- **Overview** is 1-2 sentences. Tighten PM text; move its "why" into the overview.
- **How to find it** (optional): add for UI changes that have a click path.
- **Availability** names customers or environments with dates or target weeks.
- **Coming Soon** needs an approximate timeframe in the `Release Timing:` line, not an exact date.
- **Release Announcement** `Status:` is "Available Now" or "Rolling Out [date within 1 week]". If only in Sandbox, say so and give the production target.
- **Leave out internal-only content:** the engineering reason for a change, unreleased products or dates, and selling-point guidance from release briefs and FAQs (the fact sheet lists them as `internal_only`).
- **Missing values:** a missing link stays `[Link]` and a missing date stays `TBA`, and each goes on the "Things to check" list. Never fabricate URLs or dates, and never drop a template line because its value is missing.
- **Support Article** line is Release-only. If there is none yet, keep the line as `[Link]` like any other missing link.
- **Questions & Feedback channel:** always ask the user which channel to use, even when the project docs or examples suggest one. Offer the candidates found. Leave a placeholder until answered. Never reuse a channel from another feature.
- Fix typos and dropped words in source text instead of copying them.
