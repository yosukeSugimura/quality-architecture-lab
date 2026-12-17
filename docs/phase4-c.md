# Phase 4 C — manual integrated Quality Gate

Status: implementation reviewed and corrected; local fixed-runtime verification and historical archive compatibility complete; **integrated CI execution pending** (2026-12-17). Not Verified until a full Quality Gate run on the reviewed commit and its artifacts are independently checked. No PR trigger, branch protection, deployment or shared environment. No enforcement claim.

## Required set

The reviewed scope plan ([scopes.json](../verification/gate/scopes.json)) maps every required manifest entry to exactly one of eight independent jobs. The adapter rejects any manifest entry not owned by a scope, any duplicate, and any count mismatch.

| Scope (job key) | Layer | Manifest | Required |
| --- | --- | --- | ---: |
| static | static | required-cases.json (check) | 1 |
| product-unit | unit | required-cases.json | 24 |
| http-port | integration-http-port | required-cases.json | 15 |
| real-db | integration-real-db | required-cases.json | 42 |
| db-failure | integration-real-db-failure | required-cases.json | 2 |
| safety | infrastructure-safety | required-safety-cases.json | 11 |
| gate-unit | gate-unit | required-gate-cases.json | 18 |
| gate-integration | gate-integration | required-gate-cases.json | 28 |
| **Total** | | | **141** |

Parent suites (M2b/M2c) are reviewed plan metadata, not Case IDs. Guarantee IDs, Test Case IDs and job keys are distinct.

**Why 139 → 141.** The C adapter (`ci.ts gate`) introduced two failure classes that no I-06 case exercised: binding the exact set of trusted `needs.<job>.result` values, and accepting only the exact current-attempt evidence directory set. The initial C review checked only the set predicate in an isolated JavaScript evaluation, not the TypeScript adapter. Two required cases now run the real adapter as a subprocess:

| ID | Behavior |
| --- | --- |
| I06-27 | CI adapter binds exact required job outcomes (missing / extra job key → all scopes `JOB_NOT_SUCCESS`; `failure` / `skipped` / `cancelled` → that job only; malformed needs → nonzero) |
| I06-28 | CI adapter accepts only exact current attempt scope set (download outcome not `success`, missing scope, non-directory scope, extra stale-attempt scope → `TRANSPORT_FAILED`; stale identity renamed into current name → `IDENTITY_MISMATCH`) |

Both use the adapter's own `prepare` mode as the producer and a complete synthetic eight-scope positive control that must exit 0 before and after the negatives, so each rejection is attributable. Mutation check (each guard removed temporarily): needs key-count check → I06-27 fails; extra-directory, is-directory and download-outcome checks → I06-28 fails. Existing 26 I-06 and 18 U-02 entries unchanged (manifest diff is append-only).

## Implementation review (6.3)

| Item | Finding | Action |
| --- | --- | --- |
| Gate job skip | `if: always() && github.ref == 'refs/heads/main'` skipped the gate on any other ref. GitHub reports a conditionally skipped job as **Success** to required checks ([docs](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks)). | Gate job is `if: always()` only. Non-main dispatch skips `static`, which the gate rejects. |
| Cancellation | `always()` runs the gate job on cancellation, but every step used implicit `success()` or `!cancelled()`; an all-skipped job could report success. | New final `Enforce gate outcome` step (`if: always()`) fails unless the evaluate and retain steps succeeded. |
| Checkout commit | Identity used `GITHUB_SHA` but did not assert the checked-out tree. | Every job asserts `git rev-parse HEAD == GITHUB_SHA` before install. |
| Hard-coded 139 | Adapter coverage constant duplicated the plan. | Total derived from reviewed plan counts; per-scope count and full-coverage checks unchanged. |
| Action pinning | checkout v4.2.2 `11bd719`, setup-node v4.4.0 `49933ea`, upload-artifact v4.6.2 `ea165f8`, download-artifact v4.3.0 `d3f86a1` — resolved against official tags via API. | None |
| Permissions / secrets | `contents: read`, `persist-credentials: false`, no secrets, no deployment, hosted `ubuntu-24.04`. | None |
| Runtime / lockfile | `.node-version` 22.24.0 asserted; `npm ci --ignore-scripts`; lock drift check; Node pinned in identity. | None |
| Static once | Only `static` runs typecheck; seven jobs `needs: static`. | None |
| Stale attempt | Artifact names include run ID and attempt; partial rerun leaves earlier-attempt artifacts unmatched → `TRANSPORT_FAILED`. | Now covered by I06-28. |
| TAP grammar / skip / todo / bailout / duplicates | Covered by I06-09…I06-26 and the archive check below. | None |
| Diagnostics | Gate JSON/summary contain fixed codes, job keys, known IDs and Guarantee IDs only (I06-22). | None |
| actionlint 1.7.12 + shellcheck | All eight workflows clean. | None |

Trust model unchanged: workflow, manifests and gate code come from the commit under test; review of those files is required (see [Phase 4 plan](phase4-plan.md)).

## Historical archive compatibility (6.4)

The seven successful archives were downloaded on 2026-12-17 (before expiry). ZIP SHA-256 values match GitHub metadata and earlier records; CRC is valid; entries are unique and flat. The **current** collector was run against each extracted archive with trusted identity from the jobs API, manifests and lockfile from each tested commit (`git show`), and `static: true` (historical jobs embedded their own static evidence). Historical metadata differences were normalized **only in temporary copies**: M1 legacy `run.json` (added `layer`/`staticCheck`) and M2b/M2c `suite` (removed). The harness lived outside the repository; gate code was not changed for compatibility.

| Path | Run / Job | Tested commit | Manifest blob | Cases | TAP SHA-256 (prefix) | Current collector |
| --- | --- | --- | --- | ---: | --- | --- |
| M0 Safety | 49812041971 / 153471392629 | e2e4cdd | 42959ca | 11 | ccb1673930118c37 | PASS |
| M1 Product Unit | 49812087611 / 153471547641 | e2e4cdd | 7547bd5 | 24 | b6fe730a8d8c36e6 | PASS (normalized) |
| M2a HTTP Port | 49812310508 / 153472319244 | e2e4cdd | 7547bd5 | 15 | 448ca2016c12e77a | PASS |
| M2b Real DB | 49812663385 / 153473563677 | e2e4cdd | 7547bd5 | 42 | a057c3448ecd4174 | PASS (normalized) |
| M2c DB Failure | 49812727330 / 153473785360 | e2e4cdd | 7547bd5 | 2 | ee0b3002fdef0d8c | PASS (normalized) |
| A Gate Unit | 49942193059 / 153932818765 | a96cee4 | 9c6edd2 | 18 | 6dad8609ee7b92d9 | PASS |
| B Gate Integration | 50028205978 / 154218863753 | f6ec7cc | e17f0b1 | 26 | acd405dfbb12a1f2 | PASS |

Exits, static log, runtime (`postgres:16.16@sha256:dd87c41…`, `server_version_num=160016`), cleanup/inventory diagnostics, M0 physical replacement and M0 lockfile all validated by the collector. Negative controls on the same archives: raw legacy metadata (M1/M2b/M2c) → `IDENTITY_MISMATCH`; any other run ID → `IDENTITY_MISMATCH`; the current gate's file contract (no per-job static) → `FILE_SET`; job conclusion `cancelled` → `JOB_NOT_SUCCESS`. **This shows that the report format is compatible; it is not a success of the current commit.** The real gate accepts only current-run, current-attempt evidence.

## Local verification (6.5)

Node v22.24.0 (nvm), `npm ci --ignore-scripts --no-audit --no-fund`, no lockfile drift. `npm run typecheck` exit 0; product unit 24/24; HTTP port 15/15; gate unit 18/18; gate integration 28/28 (including I06-27/28); fail/skip/cancel/todo 0. `npm audit --package-lock-only --audit-level=moderate`: 0 vulnerabilities. Real DB (42), DB failure (2) and safety (11) **not run locally**: the available Docker daemon is a shared development daemon with unrelated containers. Following [ADR 0003](decisions/0003-execution-safety.md) and [local run](local-run.md), these run only on GitHub-hosted runners. Local results are not CI evidence.

## Pending

Integrated manual run on the reviewed commit (all nine jobs from one dispatch, attempt 1), and independent verification of all nine artifacts. Dispatch requires repository write permission on the GitHub API; see the final report.

## History

- `fadd6ff` initial integrated workflow and reviewed scope plan; `90e47d4` rejects missing, extra, stale-attempt or non-directory scope entries. That pre-execution review checked the set predicate in isolated JavaScript only; it is superseded by I06-27/28 above.
