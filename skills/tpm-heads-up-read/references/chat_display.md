# Chat display (not stored in Heads Up)

Use these emojis and labels **only in messages to the user** (summaries, plans, reports). They mirror how Heads Up looks in the browser so answers scan quickly.

**Never** put them in spreadsheet cells, draft rows, titles, descriptions, or next steps. The ledger and inbox store plain values (`Timeline`, `TRUE`, and so on). Heads Up adds its own UI emojis in the app; the agent does not change that.

Contents: [Labels](#labels) · [Flags](#flags) · [Risk line](#risk-line)

## Labels

Compute Priority first ([computed_rules.md](computed_rules.md)), then show it, and Impact and Source, with these labels. The same tables are in `tpm-heads-up-write`.

<!-- shared-block:heads-up-chat-labels -->

| Priority | In chat            |
| -------- | ------------------ |
| High     | 🔴 High            |
| Medium   | 🟠 Medium          |
| Low      | 🟡 Low             |
| Unrated  | Unrated (no emoji) |

| Impact (stored) | In chat (default)      | Short on dense lists |
| --------------- | ---------------------- | -------------------- |
| Timeline        | ⏱️ Timeline & Delivery | ⏱️ Timeline          |
| Customer        | 💚 Customer Value      | 💚 Value             |
| Cost            | 💸 Cost & Liability    | 💸 Cost              |

Always show a source's name with its emoji, since some emojis are not self-explanatory.

| Source (stored)       | In chat                  |
| --------------------- | ------------------------ |
| Technical             | ⚙️ Technical             |
| People & Capacity     | 🧑‍💻 People & Capacity     |
| Dependency            | 🔗 Dependency            |
| Security & Compliance | 🛡️ Security & Compliance |
| Decisions & Alignment | ❔ Decisions & Alignment |
| Customer & Market     | 📈 Customer & Market     |

<!-- /shared-block:heads-up-chat-labels -->

## Flags

When `materialized` or `raised_to_l1` is true on an open risk:

- **🔥 Materialized** (add a day count when the question is about duration)
- **✋ Raised** (say "raised to L1" once in the lead line if the user may not know the term)

Omit both when false. Closed risks do not show these flags in chat unless the question is about history.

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
