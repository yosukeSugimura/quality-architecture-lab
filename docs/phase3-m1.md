# Phase 3 M1 — Static / Unit

Status: implemented / independent workflow ready / execution verification pending (2026-12-16).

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

The expected set is independent of execution. Source review matched 24 unique test names and IDs with the manifest; one STATIC-TYPECHECK entry. For M1 acceptance compare the actual TAP results to the snapshot, including exact names and absence of missing/extra/skip/fail/cancelled cases, and check static exit, job outcome and run identity. This is a manual review, not the Phase 4 machine gate. Artifact upload and the actual runner execution remain unverified until dispatch.
