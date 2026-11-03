# Heads Up configuration

These values point the skill at Heads Up. They are identifiers, not credentials: access is controlled by who the spreadsheet is shared with. If Heads Up is re-created or moved, update this file and the same file in `tpm-heads-up-read` and `tpm-heads-up-write`.

<!-- shared-block:heads-up-ledger-ids -->

| Name                                              | Value                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `SPREADSHEET_ID` (the Heads Up ledger, view-only) | `1ORQIeW1-vfeqdfaXWwzjbMh3nm7WaqUDxI1iejrzC80`                                                                                   |
| `APP_URL`                                         | `https://script.google.com/a/macros/workiva.com/s/AKfycbyQ1IbahHV9gukXupYfE8afqA_qDaF7rm8bMKC3ps_MEcvdPdXLXv-u5rcr-4K9lYY6/exec` |

<!-- /shared-block:heads-up-ledger-ids -->

## Links

Build a link from `APP_URL`; its query string starts with `?`:

- the Heads Up home (the list of initiatives): `APP_URL`
- an initiative: `APP_URL?l1=TPMO-9001`
- a capability's ledger: `APP_URL?l2=TPMO-9002`

An initiative or capability that is not enrolled opens a prompt that shows who can enroll it.
