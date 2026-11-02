# Chat display (not stored in Heads Up)

Use these emojis and labels **only in messages to the user** (summaries, plans, reports). They mirror how Heads Up looks in the browser so answers scan quickly.

**Never** put them in spreadsheet cells, draft rows, titles, descriptions, or next steps. The ledger and inbox store plain values (`Timeline`, `TRUE`, and so on). Heads Up adds its own UI emojis in the app; the agent does not change that.

Contents: [Priority](#priority) · [Flags](#flags) · [Impact](#impact) · [Risk line](#risk-line)

## Priority

Compute Priority first ([computed_rules.md](computed_rules.md)), then show:

| Priority | In chat            |
| -------- | ------------------ |
| High     | 🔴 High            |
| Medium   | 🟠 Medium          |
| Low      | 🟡 Low             |
| Unrated  | Unrated (no emoji) |

## Flags

When `materialized` or `raised_to_l1` is true on an open risk:

- **🔥 Materialized** (add a day count when the question is about duration)
- **✋ Raised** (say "raised to L1" once in the lead line if the user may not know the term)

Omit both when false. Closed risks do not show these flags in chat unless the question is about history.

## Impact

Stored values are `Timeline`, `Customer`, `Cost`. In chat, prefix with the same emojis Heads Up uses:

| Stored   | In chat (default)      | Short on dense lists |
| -------- | ---------------------- | -------------------- |
| Timeline | ⏱️ Timeline & Delivery | ⏱️ Timeline          |
| Customer | 💚 Customer Value      | 💚 Value             |
| Cost     | 💸 Cost & Liability    | 💸 Cost              |

## Source

Always show the name with the emoji, since some emojis are not self-explanatory.

| Stored                | In chat                  |
| --------------------- | ------------------------ |
| Technical             | ⚙️ Technical             |
| People & Capacity     | 🧑‍💻 People & Capacity     |
| Dependency            | 🔗 Dependency            |
| Security & Compliance | 🛡️ Security & Compliance |
| Decisions & Alignment | ❔ Decisions & Alignment |
| Customer & Market     | 📈 Customer & Market     |

## Risk line

First line, then bullets (no table):

`[R-0042](https://example.com/exec?risk=R-0042) · Title · Status · 7d over`

- The risk ID is the markdown link (see [Links](data_model.md#links)); never a bare URL. Add `· 7d over` only when past update due.
- First bullet, **unlabeled**: priority, then any flags, then impact and source.
- Then **Owner**, **Description** (one short line, trimmed if long), **Next step** ("none" when blank; **Outcome** on a Closed risk).
- Lead line: count and scope first; you may use **✋ Raised** in the lead when summarizing L1 visibility.

Example:

[R-0042](https://example.com/exec?risk=R-0042) · Platform API may slip the March release · Responding · 7d over

- 🔴 High · ✋ Raised · ⏱️ Timeline · 🔗 Dependency
- Owner: Jordan Avery
- Description: Because Platform has not committed the API to Q1, our launch may slip and miss the March release.
- Next step: Identity confirmed for Sprint 42
