# Phase 3 M0 — Safety / Existing Coverage

Status: implementation added / execution verification pending. Owner approved M0, 2026-12-16.

## Existing coverage inventory

Source: verification/phase2.test.mjs at Phase 2 baseline e6af6a8e753e3c05cbbd8d315bd7139e900a1f95, Run #3 (see phase2-evidence.md). Keep historical evidence; no claim of new execution.

| Existing assertion | Reuse target | Gap |
| --- | --- | --- |
| full typecheck | S-01 | TS tests/helper inclusion in M1 |
| validator invalid binding/identity | M0 infrastructure | physical checkout replacement and failure path |
| unauthenticated 401 | I-01 | repo call count, unavailable, spoof body/query |
| viewer/header spoof PATCH 403 | I-01/I-03 | independent per-case state, other spoof inputs |
| same ID A/B GET | I-02/I-03 | editor A GET, case-level IDs |
| no membership and missing GET; no membership PATCH | I-02 | missing PATCH parity |
| malformed JSON / blank name | I-04 | boundary matrix, content type, call count |
| permitted normalized PATCH / independent all-row readback | I-03 | explicit case ID, unknown role constraints/port |
| constraint failure 500 / all rows unchanged | I-05 | zero-row, unknown outcome, read failure |
| normal / controlled-failure container cleanup | M0 infrastructure | volume inventory, startup interruption and ownership refusal |
| no policy matrix | U-01 | implement M1 |

No new product tests in M0; existing assertions remain unchanged except synthetic auth lookup and infrastructure inventory. Move assertions to formal IDs in M2, not duplicate them.

## Implemented changes

- Keep raw pg Pool private. VerifiedDatabase checks each acquired physical client using read-only DB/role/owner/privilege query before returning it. All repository operations, fixture DDL/DML and independent readback use guarded query/connect. Verification failure discards client; no caller SQL. No automatic retry of transactions.
- Reject ambient PG* / DATABASE_URL before Docker startup, before Pool creation and before checkout. Conservative refusal rather than mutating process environment. Dedicated loopback config and random credentials unchanged. Server statement timeout precedes client query timeout; discard client after precommit query failure even if rollback succeeds.
- Validate exact container ID/label before bootstrap and cleanup. Cleanup promise is idempotent; failure is propagated, not treated as success. Do not remove unverified resources. Startup errors sanitized (Docker command arguments may contain generated passwords).
- Interactive listen/abort race: shutdown waits for pending listen settlement before closing and cleaning DB. No change to Product Contract.
- Existing real-DB tests compare container and volume inventories before/after. M0-01 fake physical checkout checks same-client verification and denied caller SQL; M0-02 tests ambient config and ownership validator; M0-03 pre-abort and ambient refusal checks actual inventory. No external DB used.

## Review / pending

Existing manual Phase 2 verification workflow runs the expanded file without workflow changes, main only, contents:read, no Deploy/secrets/shared DB. Re-run on this commit for full typecheck and runtime evidence; editing environment has no Docker proof. M0 not complete until verification.

Remaining gaps: actual mid-bootstrap abort/failure injection, cleanup refusal at orchestration boundary (validator alone is not proof), actual replacement physical connection against owned DB, interactive entrypoint signal exercise, and Docker run timeout/create race. Do not claim these are verified. A malicious process controlling Docker/socket or arbitrary code is outside the lab threat model. Forced kill/daemon failure can leave resources; no broad cleanup. Subsequent M0 refinement should use controlled injection/owned DB only, not target an actual shared endpoint. M1/M2 not started.
