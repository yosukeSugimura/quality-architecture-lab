# M3 — Migration and same-commit verification

Status: migration implemented / source reviewed / execution pending (2026-12-16). Owner approved duplicate reduction. Historical M0–M2c evidence remains scoped to its original tested commits.

## Migration reconciliation

| Removed legacy assertion in Phase 2 combined test | Verified replacement |
| --- | --- |
| unauthenticated GET 401 | I01-01-plain |
| viewer A GET / editor B GET | I02-01-viewer-a / I02-02-editor-b |
| viewer nonmember B GET / other-tenant-only A GET | I02-03 / I02-05 |
| viewer header spoof PATCH 403 | I01-03 (actual HTTP/observed port) + I03-02-viewer (real DB unchanged) |
| nonmember PATCH 404 | I02-04 |
| malformed JSON / blank name | I04-06 / I04-04-empty |
| denial readback / normalized editor PATCH / target-only change | I02-03–06, I03-01/02 and I04 invalid cases (per-case all rows including memberships) |
| real CHECK rejection 500 / unchanged rows | I05-01 (also explicit rollback and recovery) |

Old combined test removed, not the infrastructure checks. The original representative case uses different synthetic users for some 404 inputs; replacement checks equivalent failure class with adversarial multi-tenant fixture, not literal request duplication. Header spoof is covered at HTTP/Port and denial state at real DB separately. No product test or production source changed. No new product IDs. Historical file is available at prior commit e96656cc01a744f71739b4d545f9626e3283f49e.

## Retained safety scope

- M0-01–08 unchanged byte-for-byte, including fail-closed checkout, ambient configuration, ownership refusal, startup checkpoints and pending listener shutdown.
- M0-09 validators and M0-11 controlled failure cleanup retain original bodies; only names receive IDs.
- M0-10 retains version, actual backend PID replacement and independent fixture readback, normal cleanup and inventory. Adds a fixture row count assertion and successful cleanup diagnostic. Removes HTTP product requests, synthetic bearer auth and the associated direct listener; actual listener lifecycle remains M0-08 plus M2 suites' localListener hooks. No redundant product request in safety suite.
- Exactly 11 stable required safety names in separate reviewed manifest. Do not count them as product Guarantee IDs.

The existing phase2-verification.yml path is retained to avoid breaking historical links. Display name becomes M0 Safety Verification; runs only verification/safety.test.mjs. Reuse M2b fixed runtime/evidence workflow pattern. Preserve npm audit (moderate threshold), full typecheck, pinned Node/image, lockfile and read-only permissions. Static/audit/runtime failure blocks DB suite. No broad cleanup, deploy, shared DB or secrets. Artifact m0-evidence-<run_id>-<attempt> contains nine files: required-safety-cases.json, package-lock.json, run.json, static.log/static.exit, postgres-image.txt/image-digests.json, safety.tap/safety.exit. Seven-day retention; partial failure evidence not success. Audit result is independently checked in job logs. Four product workflows unchanged; no new combined workflow or automated gate.

## Same-commit execution instructions

1. After migration commit, record its full main SHA as target. Do not modify main until all five dispatches are created. Select main in each manual workflow; confirm actual head_sha equals target for every run. If main changes, do not combine different SHAs; rerun all required scopes on a single reviewed target.
2. Dispatch these five existing workflows independently (parallel is safe on separate ephemeral hosted runners; do not parallelize DB suites on a shared local daemon).
   
| Workflow path | Expected result |
| --- | --- |
| .github/workflows/phase2-verification.yml | 11 safety cases, audit success, static, runtime and cleanup |
| .github/workflows/m1-static-unit.yml | static + 24 unit cases |
| .github/workflows/m2a-http-port.yml | static + 15 port cases |
| .github/workflows/m2b-real-db.yml | static + 42 child cases + parent |
| .github/workflows/m2c-db-failure.yml | static + 2 child cases + parent |

3. Review all jobs and artifacts for the exact commit/run/attempt, digest, manifest blob, exit codes, exact names and plan, no missing/extra/duplicate/fail/skip/cancel/todo. M0 top-level 11; M1 24; M2a 15; M2b nested 42 plus parent; M2c nested 2 plus parent. For DB paths verify pinned image and actual server_version_num=160016, cleanup/inventory evidence. M0 audit job log must pass; lockfile artifact must match tested commit. M1 artifact has unit.tap/unit.exit; other product paths integration.tap/integration.exit. Static is one unique required check even though repeated per workflow. Total product 83 cases + 1 check; separate safety 11. Do not infer success from aggregate counts.
4. Record run URLs, artifact digest, actual outcomes and limitations in M3 final record and update Guarantee Mapping. Phase 3 remains open until evidence review. Docs-only closure commit may reference tested SHA; future source changes require revalidation. No automated PR gate in this phase.

## Review status

Source comparison preserved M0-01–08, validator and controlled failure bodies; 83 product entries and static check unchanged; no production source, lockfile, Node or dependency changes. No new framework. UI/E2E remains Conditional; Release Smoke undefined; G-01–G-03/U-02/I-06 Phase 4. Forced termination, daemon failure, external auth, actual ambiguous commit resolution and concurrent roles remain outside verified scope. Actual post-migration typecheck/audit/runtime/cleanup and full same-commit evidence pending. No workflow dispatched in this implementation.
