# Sample program plan (synthetic)

## 6. Milestone plan

| M-ID | Milestone | Success criteria (binary pass/fail) | Target date | Owner | Owner email (optional) | Depends on (M-IDs) | Critical path? (Y/N) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | Design review | Review signed off, no open items | 2027-01-11 | Avery Lane | avery@example.com | — | Y |
| M02 | API contract frozen | Contract v1 merged | 2027-01-25 | Blake Ortiz |  | M01 | Y |
| M03 | Beta | Zero P1 bugs, "soft" launch ok | 2027-02-22 | Casey Park |  | M01, M02 | N |
| M05 | GA | Launched to all regions | TBD | Avery Lane |  | M03 | Y |

## 6a. Monday.com milestone import companion

```csv
Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status
Design review,M01,2027-01-11,avery@example.com,"Review signed off, no open items",,Y,Not started
API contract frozen,M02,2027-01-25,,Contract v1 merged,M01,Y,Not started
Beta,M03,2027-02-22,,"Zero P1 bugs, ""soft"" launch ok","M01,M02",N,Not started
GA,M05,,,Launched to all regions,M03,Y,Not started
```
