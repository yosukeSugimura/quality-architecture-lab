# Phase 3 M0 — Safety / Existing Coverage

Status: Complete (2026-12-16) — Run #5 verified and owner accepted. Owner approved M0, 2026-12-16.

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

## Run #4 evidence

- [Run #4](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49778754679), 2026-12-16 19:48 JST, commit `749de410b02fe6392ca2d897a84a2d9638c70bb2`, job `153356177391`.
- All 12 reported steps success; Node 22.24.0, PostgreSQL server_version_num=160016, pinned digest matched, npm ci, npm audit 0 vulnerabilities, full typecheck success.
- TAP: 6 tests, 6 pass, 0 fail/cancelled/skipped, 4792.951059 ms.
- Existing three representative checks and M0-01/02/03 passed. Container/volume inventory comparisons succeeded. M0-01 is a fake checkout test, not an actual replacement connection proof.
- Artifact 16988648742, ZIP SHA-256 `dc364516a22a75c94d2546020cd4b3e89f04026c52ea9a94fcb0131d8fa84257` (GitHub metadata only; archive not downloaded). Expires 2026-12-23.

## Remaining failure-path implementation

| Case | Boundary | Expected evidence (verified by Run #5) |
| --- | --- | --- |
| existing real DB test extension | actual pool checkout | discard first physical client, new backend PID, guarded query returns same fixture |
| M0-04 | actual removal authorization helper | mismatched label/ID never calls injected remover; matching identity invokes it once |
| M0-05 | actual owned DB startup | controlled failure immediately after container creation; resource inventory unchanged |
| M0-06 | actual owned DB startup | abort after admin bootstrap, before app connection/fixture; inventory unchanged |
| M0-07 | actual owned DB startup | abort on verified physical client before fixture SQL; release client and inventory unchanged |
| M0-08 | actual shared loopback listener lifecycle | stop during pending listen settles, closes listener, cleanup exactly once |

The checkpoint seam accepts only stage names; no host/port/credentials/command replacement. The same verified client is used for fixture SQL, with cancellation checked immediately before it. The removal callback test is side-effect-free and uses the production authorization helper. No mismatched real container is created, relabeled or removed. The listener helper is shared with the interactive entrypoint; the test invokes the actual helper, not an OS signal to the interactive process. No credentials are printed.

## Review / verification

Existing manual Phase 2 verification workflow runs the expanded file without workflow changes, main only, contents:read, no Deploy/secrets/shared DB. Run #5 executed 11 top-level tests, including the actual replacement assertion inside the existing DB test. M0 accepted within the defined safety scope. No new product Guarantee claims.

Limits: checkpoint injection is at deterministic stage boundaries, not an interrupted Docker command or network partition. Actual adversarial endpoint substitution, OS signal delivery to the interactive process, Docker run timeout/create race, forced kill and daemon failure are not demonstrated. The removal test establishes the shared authorization boundary, not Docker behavior on a foreign resource. Whole-daemon volume inventory is only meaningful on dedicated quiet runner; do not use on shared Docker. A malicious process controlling Docker/socket or arbitrary code is outside lab threat model. No broad cleanup. M1 implementation begins after acceptance; M2 not started.

## Run #5 / final acceptance

- [Run #5](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49782766284), 2026-12-16 20:10 JST, commit `50c9085cad36be1afbd51a1271017ab710c629c2`, job `153369998422`, attempt 1. All 12 reported steps succeeded.
- Node 22.24.0; PostgreSQL server_version_num=160016; pinned image digest matched; npm ci, npm audit 0 vulnerabilities and full typecheck succeeded.
- TAP: 11 tests, 11 pass, 0 fail/cancelled/skipped, 9878.871289 ms. Existing baseline, M0-01–08 and real physical replacement assertion passed. Container/volume inventories matched in tested scenarios.
- Artifact 16993166128, ZIP SHA-256 `61de78ca2497d89aa940f567ffea3f2671181b09954553d4aa075d243afd64b4` (GitHub metadata; archive not independently downloaded). DEP0040/DEP0169 warnings remain, not traced.
- Owner approved closure; M0 Complete. Actual mismatched endpoints, mid-command daemon interruption and OS signal delivery remain unverified as described above. M0 is not a production-security certification. M1 does not require DB access.

## M3 migration (current execution path)

Historical Run #5 remains unchanged. The three original top-level checks retain their safety assertions under stable IDs M0-09 (validators), M0-10 (real DB version, physical replacement and fixture consistency, normal cleanup) and M0-11 (controlled failure cleanup). M0-01–08 are byte-for-byte unchanged. Product HTTP assertions moved to already verified M2 cases; the old combined HTTP lifecycle is replaced by existing M0-08 plus the M2 suites' listener cleanup. Current source is [safety.test.mjs](../verification/safety.test.mjs), exact expected set [required-safety-cases.json](../verification/required-safety-cases.json), execution [M0 Safety Verification](../.github/workflows/phase2-verification.yml) (same workflow path, renamed display name). See [M3 review](phase3-m3.md). Current post-migration execution pending; no retroactive change to evidence.
