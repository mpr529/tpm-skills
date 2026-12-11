# tpm-jira-hierarchy-scan — audit playbook

> Loaded by [SKILL.md](../SKILL.md) before Task 2. It holds the audit questions, the ways this data misleads, and the four audit documents.

## Audit questions

Work through them in order; later ones depend on earlier answers.

| Question | Test |
| --- | --- |
| Is an L2 overloaded? | Its name describes fewer than half the epics under it. Secondary signals: epics spanning more than three months, more than one eng lead, a placeholder date |
| Is an epic a container or a deliverable? | Nobody can state the condition under which it closes. Signals: a bare year in the name, words like support or misc, hundreds of children, children older than the epic |
| Should two epics merge? | They carry different classifications. If so, merging moves tickets between initiative and KTLO; prefer renaming |
| Is an epic dormant or alive? | Three signals together: last updated over 12 months, no active children, neither linked nor labelled |
| Is volume machine-generated? | Near 1:1 overlap between a templating label and a source label, templated summaries, creation bursts, a high Declined rate |
| Are milestone names colliding? | Two epics in one track claim the same milestone number under different naming schemes |
| Where does unstaffed work go? | If any of it is in flight, it gets an L2. If none is, use status Opportunity at L2 |

Split an overloaded L2 by how the work is staffed, not by how a document organizes it. An L2 with a single epic is usually a milestone in disguise. Containers are not automatically wrong: bound them (quarterly, automated intake separate from human intake) rather than banning them.

## Ways this data misleads

| # | Trap | Check |
| --- | --- | --- |
| 1 | Inferring L3 linkage from an L2-only export | Query the chains directly before saying anything about L3 linkage |
| 2 | Reading the Gap Finder count as the whole project | Take the Gap Finder's count from `initiative epics` `counts` or the dashboard, never recomputed, and compare it with all unresolved epics; the gap is the blind spot |
| 3 | Ignoring label-only epics | Count them separately; labels are slated for deprecation |
| 4 | Treating quarter tags as classification | Count quarter-tag-only epics as unclassified |
| 5 | Missing machine-generated volume | Look for label overlaps and templated summaries before judging capacity |
| 6 | Treating resolved as done | Break resolved counts down by resolution; Declined is not output |
| 7 | Containers that escape year filters | Look for epics created in late December that name the next year |
| 8 | Cloned epics carrying old children | Trace the clone chain when an epic has children older than itself |
| 9 | Several Contents links on one epic | Count Contents links per epic; more than one is an anomaly |
| 10 | Chains longer than two hops | Follow the chain until it ends, not until it leaves TPMO |
| 11 | Quoting ticket counts as capacity | State the caveat in writing every time |
| 12 | The same summary at two levels | Compare L1 and L2 summaries for duplicates |
| 13 | Child counts crossing projects | State which child-count convention was used |
| 14 | A theme's ticket count read as a programme | Read a sample and check the named owners have volume there before proposing an L2 |
| 15 | Assuming team restructures relieve a shared L2 | Compute the shared L2's link count before and after |

Two meta-traps: looking for the expected failure (orphans) instead of what is there (often one overloaded L2), and recommending changes from a partial picture.

## Audit documents

Keep four separate documents. Each carries this line at the top until changes are applied: "SIMULATION. No change in this document has been applied."

| Document | Audience | Holds |
| --- | --- | --- |
| Proposal | PM, leads, PMO | Context, two to four findings with numbers, the L2 table (name, question it answers, epics, lead), special cases, expected reporting impact, what it does not fix, decisions needed grouped by owner, and a sequence that leads with the least contested changes |
| Change ledger | Whoever applies changes | One row per change: `\| ID \| System \| Change \| Approver \| Status \|`, status proposed → approved → applied → verified, grouped by change type |
| Simulated portfolio view | The PM | Before and after rows in the dashboard's shape, with every status and date justified; TBD rather than invented dates |
| Invisible work | The EM | Where work hides ranked by measured size, links that mislead, and enforcement ordered: board swimlanes, saved filters, a definition of ready, a bounded container policy, a scheduled read-only scan |

Never recommend a mandatory epic-link field: required fields produce compliance, not accuracy.
