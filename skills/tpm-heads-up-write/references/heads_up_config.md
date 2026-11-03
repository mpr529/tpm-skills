# Heads Up configuration

These values point the skill at Heads Up. They are identifiers, not credentials: access is controlled by who each spreadsheet is shared with. If Heads Up is re-created or moved, update this file and the same file in `tpm-heads-up-read` and `tpm-heads-up-onboarding`.

<!-- shared-block:heads-up-ledger-ids -->

| Name                                              | Value                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `SPREADSHEET_ID` (the Heads Up ledger, view-only) | `1ORQIeW1-vfeqdfaXWwzjbMh3nm7WaqUDxI1iejrzC80`                                                                                   |
| `APP_URL`                                         | `https://script.google.com/a/macros/workiva.com/s/AKfycbyQ1IbahHV9gukXupYfE8afqA_qDaF7rm8bMKC3ps_MEcvdPdXLXv-u5rcr-4K9lYY6/exec` |

<!-- /shared-block:heads-up-ledger-ids -->

Used only by this skill:

| Name                                                                                | Value                                          |
| ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| `INBOX_SPREADSHEET_ID` (the agent inbox; the only spreadsheet this skill writes to) | `1Akn753ZqYtwSA5-mwdzz200AYUoioVjKlAtyS0JKukQ` |
| `PEOPLE_SPREADSHEET_ID` (the headcount directory, read only)                        | `1dBK_7kxs4DpT29Myxa9b8s-4WKH4c2ocDG3IuQHtPvk` |

## Links

Build a link from `APP_URL`; its query string starts with `?`:

- a capability's ledger: `APP_URL?l2=TPMO-9002`
- an initiative: `APP_URL?l1=TPMO-9001`
- a risk: `APP_URL?risk=R-0042`
