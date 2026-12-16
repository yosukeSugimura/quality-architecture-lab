# M2a — HTTP / Port integration

Status: Complete — artifact verified / owner accepted (2026-12-16). Owner approved M2 plan.

Actual HTTP adapter and application/policy, synthetic auth and observed Repository only. No database import at runtime, Docker, external auth, deployment or new dependencies. Bind exclusively to ephemeral 127.0.0.1 via existing localListener; redirect error and request timeout; cleanup registered before listen. Per-case isolated call log, no persistent state. Responses compared against exact fixed Contract status/body, not production-derived expectations.

| ID family | Count | Evidence |
| --- | ---: | --- |
| I01-01 | 4 | unauthenticated plain/header/query/body, auth only |
| I01-02 | 2 | unavailable/throw, auth only, exact generic 500 |
| I01-03–05 | 3 | viewer spoof, actual membership arguments, read, no update |
| I03-04 | 2 | unknown role GET/PATCH denied, no update |
| I05-02 | 1 | unknown outcome 500, normalized update exactly once |
| I05-03-http | 1 | missing update 404, exactly one update |
| I05-04 | 2 | membership/read failure, exact generic 500, no later call |

Body spoof uses syntactically valid JSON with extra keys. C-04 authorization precedes C-06 semantic validation; expected 403 for viewer, not 400. Synthetic marker in thrown errors is excluded by exact response assertions. No claim about actual DB rollback, state, or uncertain commit outcome. Observed calls assert order and arguments; synthetic repository intentionally does not implement SQL/membership logic. Real DB verification remains M2b/c. I04 syntax/content-type cases remain planned for observed real repository in M2b. Existing Phase 2 checks retained until replacement proven; no duplicate policy matrix.

Manifest retains the M1 checks and 24 cases unchanged, adds 15 unique required IDs with layer integration-http-port. It is still a partial Phase 3 manifest; M1 acceptance must filter unit entries. Source reviewed for name/ID uniqueness and exact correspondence. No automatic gate.

Run with pinned Node and locked dependencies: `npm run typecheck`, `npm run test:integration:port`. Existing M1 workflow remains unchanged. The authorized [M2a HTTP Port Integration workflow](../.github/workflows/m2a-http-port.yml) is manual, main-only, uses a GitHub-hosted ubuntu-24.04 runner, contents: read, SHA-pinned actions, exact Node version and npm ci --ignore-scripts. It runs full typecheck and the existing port-only npm command. No Docker, DB, external auth, deploy, secrets or dependency changes. Workflow execution is not part of this change. Full runner evidence required before marking I-01 Verified or M2a complete. I-03/I-05 remain partial even after M2a passes. M2b/c not started.

## Independent workflow / evidence review

Reuse the M1 evidence layout, without introducing a shared workflow abstraction or gate. The workflow retains a seven-day artifact named m2a-evidence-<run_id>-<attempt> containing required-cases.json (full reviewed manifest snapshot), run.json (commit/run/attempt/job/Node/layer/staticCheck), static.log/static.exit and integration.tap/integration.exit. Only required cases with layer integration-http-port belong to this execution; the 24 M1 unit cases in the snapshot are not expected to run. STATIC-TYPECHECK is repeated because new TS tests/helpers must compile. M1 historical evidence is unchanged.

Source review: all 15 unique required port IDs and names match the two explicit test files. The test command imports actual HTTP/application/policy and loopback listener, with synthetic auth and Repository; no DB runtime import. Full typecheck may resolve pg types but does not connect to a DB. npm ci fetches locked dependencies from the registry. No new audit step; existing Phase 2 audit remains separate. Static and integration exit codes are preserved through tee using PIPESTATUS; log write errors fail the step. Integration is attempted even if static fails, provided static was attempted and the run is not cancelled. Artifact retention on failure is best effort, not evidence of success. No automatic manifest verdict or merge enforcement (Phase 4).

Acceptance: verify job/run identity, both exit codes zero, downloaded ZIP digest and six files, manifest snapshot equality with tested commit, exact 15 port case names with no missing/extra/duplicate/fail/skip/cancel/todo. Record actual evidence only after dispatch. Source review and runner/artifact verification completed (see final evidence below). I-01 may be verified after success; I-03/I-05 remain partial until real DB cases pass.

## Final evidence / acceptance (2026-12-16)

- [M2a Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49805063681), 22:14 JST, commit `b9a2f25697035fa006f687acc304ef4494bd632c`, attempt 1, job 153446903004 (http-port); all 11 reported steps successful.
- [Artifact 17003982098](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49805063681/artifacts/17003982098), m2a-evidence-49805063681-1, 2710 bytes, expires 2026-12-23. Independently downloaded ZIP SHA-256 `f208743fc40d31c9fd6b16880880c09809f7b83b85859ccc39a20f3b2e42e6a6` matches metadata. CRC valid; exactly six expected unique entries.
- run.json matches commit/run/attempt/job, Node v22.24.0, layer integration-http-port and STATIC-TYPECHECK. static.log contains tsc --noEmit; both static.exit and integration.exit contain 0. Manifest Git blob `da3c5274669e2d8f35da0e904d9274f40216f030` matches tested commit; SHA-256 `bc6601c0557d4cb8bef36b73213b32aa4883e346539ab7676d63e1ca059d0dde`.
- integration.tap SHA-256 `b460f47e28262d38f710b4ec855f2643e02cf8c8182051baef1b97060404382e`. Plan 1..15; exact required integration-http-port names, no missing/extra/duplicate; 15 pass, 0 fail/cancelled/skipped/todo, 217.118338 ms. No skip/todo case directives. Job log agrees; generic resource operation failure messages expected in two injected-error cases. npm preamble precedes TAP.
- I-01 Verified (9 cases); I-03 partial (2 port cases; real DB remains); I-05 partial (4 port cases; real transaction/zero-row remain). S-01 typecheck passed on this commit; U-01 historical evidence unchanged. This proves tested HTTP/port contracts, not actual DB state or external auth. Owner approved M2a closure. Artifact lifetime is limited; this record preserves identity, checksums and results, not original ZIP. No new run or application change in closure commit.
