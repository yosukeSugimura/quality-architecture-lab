# Phase 3 M1 — Static / Unit

Status: implemented / execution verification pending (2026-12-16).

M0 accepted using [Run #5](phase3-m0.md). M1 implements only S-01 and U-01 from the reviewed mapping. No Product source changes, dependencies, DB, HTTP or E2E execution are necessary for Unit.

## Required verification

| ID | Boundary | Expected |
| --- | --- | --- |
| STATIC-TYPECHECK | tsc --noEmit (src and tests) | strict compilation; Action union, auth/update discriminants and untrusted membership result remain aligned with existing Contract |
| U01-01 | viewer/read | allow |
| U01-02 | viewer/update | deny |
| U01-03 | editor/read | allow |
| U01-04 | editor/update | allow |
| U01-05-* | unknown role x read/update | deny (string, null, undefined, number, object) |
| U01-06-* | unknown action x viewer/editor | deny (string, null, undefined, number, object) |

[Required manifest](../verification/required-cases.json) explicitly lists all 24 unit case IDs and one static check. Expected values are written directly in tests from C-03/C-04/C-05. No expected-set generation from runner results. Negative cases are independent so failure names identify the specific boundary. Unknown role/action representative values are not an exhaustive proof over arbitrary JS values. Static checks do not validate runtime authorization or architecture import directions; membership intentionally remains string|null at the external port.

## Execution

On an isolated development environment with pinned Node and installed locked dependencies:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run test:unit
```

No Docker, DB or external service is used by either verification command. npm ci itself downloads registry packages when needed. Existing manual Phase 2 workflow remains unchanged; it runs the expanded typecheck but not the new unit command. An independent runner workflow or extension requires explicit authorization per the Phase 3 plan. Before claiming M1 Complete, obtain full typecheck and unit results on the implementation commit, compare exact case names/IDs to the manifest, confirm no missing/extra/skip/fail/cancelled results, record run/commit. Automated gate/collector is Phase 4. M2 integration tests and manifest entries remain out of scope.
