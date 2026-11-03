# Heads Up configuration

These values point the skill at Heads Up. They are identifiers, not credentials: access is controlled by who the spreadsheet is shared with. If the spreadsheet or the app is ever re-created, update this file and the same file in `tpm-heads-up-write` and `tpm-heads-up-onboarding`.

<!-- shared-block:heads-up-ledger-ids -->

| Name                                              | Value                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `SPREADSHEET_ID` (the Heads Up ledger, view-only) | `1ORQIeW1-vfeqdfaXWwzjbMh3nm7WaqUDxI1iejrzC80`                                                                                   |
| `APP_URL`                                         | `https://script.google.com/a/macros/workiva.com/s/AKfycbyQ1IbahHV9gukXupYfE8afqA_qDaF7rm8bMKC3ps_MEcvdPdXLXv-u5rcr-4K9lYY6/exec` |

<!-- /shared-block:heads-up-ledger-ids -->

`APP_URL` already ends in `/exec`; a link adds a query string starting with `?`.
