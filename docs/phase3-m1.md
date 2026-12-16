# Phase 3 M1 — Static / Unit

Status: Complete — Artifact verified / owner accepted (2026-12-16).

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

No Docker, DB or external service is used by either verification command. npm ci itself downloads registry packages when needed. Existing manual Phase 2 workflow remains unchanged. The authorized [M1 Static and Unit workflow](../.github/workflows/m1-static-unit.yml) is manual, main-only, with an isolated GitHub-hosted runner and contents: read. It installs pinned dependencies without lifecycle scripts, checks the exact Node version and configuration drift, then runs the same local static/unit commands. No Docker service, database, app startup, deploy, or secrets are used. Unit runs even if static fails, so long as static was attempted and the run is not cancelled; failures still propagate. Before claiming M1 Complete, obtain full typecheck and unit results on the implementation commit, compare exact case names/IDs to the manifest, confirm no missing/extra/skip/fail/cancelled results, record run/commit. Automated gate/collector is Phase 4. M2 integration tests and manifest entries remain out of scope.

## Evidence review

The workflow retains a seven-day artifact named m1-evidence-<run_id>-<attempt> with a snapshot of required-cases.json, run.json (commit/run/attempt/job/Node), static.log/static.exit and unit.tap/unit.exit. The two verification commands preserve their exit status through tee; a log write error also fails the step. Failed runs may retain partial evidence; absence of a report is not success. Static log and TAP output contain only source/type diagnostics and synthetic policy cases, not environment dumps or credentials. Dependencies are fetched from the registry during npm ci; no new audit step (existing Phase 2 path retains dependency audit).

The expected set is independent of execution. Source review matched 24 unique test names and IDs with the manifest; one STATIC-TYPECHECK entry. For M1 acceptance compare the actual TAP results to the snapshot, including exact names and absence of missing/extra/skip/fail/cancelled cases, and check static exit, job outcome and run identity. This is a manual review, not the Phase 4 machine gate. The final run and downloaded artifact were verified below.

## Final evidence / acceptance

- [M1 Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49785365301), 2026-12-16 20:24–20:25 JST, commit `72b9922fd6d9b32873af190bb285b1415b987ebf`, attempt 1, job ID 153378897362 (static-unit), all 11 reported steps successful.
- [Artifact 16993940481](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49785365301/artifacts/16993940481), m1-evidence-49785365301-1, 2276 bytes, expires 2026-12-23. Independently downloaded ZIP SHA-256 `89a7c05f069a6b4f0110cf33c4afd7812d4132675935af21c2f3084e4ccb2981` matches GitHub metadata; CRC check passed, exactly six unique expected entries.
- run.json matches commit/run/attempt/job and Node v22.24.0. static.exit and unit.exit both 0; static.log shows tsc --noEmit. Artifact manifest Git blob SHA-1 `03cb5076a0c87c29330e4ac3fed8004986f214e3` matches the reviewed commit; manifest SHA-256 `40112f7e66b41366608b063bdd36165afcc8365f84cd586d19c58142cb49ac7e`.
- unit.tap SHA-256 `be4814824e4deaae5eae490a496de1a95adbdc8e5d39353ca554aed4232f6539`. TAP plan 1..24, exact 24 required names, no missing/extra/duplicate, 24 pass, 0 fail/cancelled/skipped/todo, 113.843568 ms. No skip/todo directives on case results. Job logs independently agree. npm command preamble precedes TAP; do not assume the file is a pure TAP stream for later automated ingestion.
- Manual comparison establishes S-01 and U-01 as Verified for this commit and scope. Static 1 + Unit 24 required items pass. M1 Complete per owner instruction. DEP0040/DEP0169 warnings remain untraced; npm audit is not part of this workflow. The archive is time-limited; this record retains identity, checksums and results, not the original ZIP. No new run or application change in closure commit. Phase 4 automated collection/merge enforcement is not implemented.
