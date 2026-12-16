# M3 — Migration and same-commit verification

Status: Complete — same-commit evidence independently verified / owner accepted (2026-12-16). Owner approved duplicate reduction. Historical M0–M2c evidence remains scoped to its original tested commits.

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

Source comparison preserved M0-01–08, validator and controlled failure bodies; 83 product entries and static check unchanged; no production source, lockfile, Node or dependency changes. No new framework. UI/E2E remains Conditional; Release Smoke undefined; G-01–G-03/U-02/I-06 Phase 4. Forced termination, daemon failure, external auth, actual ambiguous commit resolution and concurrent roles remain outside verified scope. Post-migration typecheck/audit/runtime/cleanup and full same-commit evidence verified below. Dispatches were performed by the owner.

## Final same-commit evidence (2026-12-16)

Tested SHA `e2e4cdd459bd5738b5b19a8bd964fe8639257bbe`. All five selected workflow runs completed successfully, all reported steps successful. Attempt 1 for each. M2b Run #2 also succeeded; use latest Run #3 only, not double counting.

| Scope | Run | Job | Artifact | Bytes | Required cases | Test duration (s) |
| --- | --- | --- | --- | ---: | ---: | ---: |
| M0 | [49812041971](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812041971) | 153471392629 | [17005444074](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812041971/artifacts/17005444074) | 5051 | 11 | 9.161584244 |
| M1 | [49812087611](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812087611) | 153471547641 | [17004624409](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812087611/artifacts/17004624409) | 3505 | 24 | 0.09055054 |
| M2a | [49812310508](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812310508) | 153472319244 | [17006163948](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812310508/artifacts/17006163948) | 3549 | 15 | 0.308622589 |
| M2b | [49812663385](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812663385) | 153473563677 | [17007188448](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812663385/artifacts/17007188448) | 4759 | 42 | 2.859530442 |
| M2c | [49812727330](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812727330) | 153473785360 | [17006758873](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49812727330/artifacts/17006758873) | 3712 | 2 | 2.125415665 |

ZIP and TAP SHA-256 (actual downloaded bytes, verified by Python zipfile/hashlib):

| Scope | ZIP SHA-256 (matches GitHub metadata) | TAP SHA-256 |
| --- | --- | --- |
| M0 | `c8e8b10aaf9d445c58435366fc7feeef434b1cca097975ac77a44c2360d1b152` | `ccb1673930118c3745fc77f742fe3365642ccb3fd21eb05dd7ae3357b7bbbb45` |
| M1 | `5143ab5a0446ce09c03c4326fcebd48aa5a7e2cb8185d46493911b90580b10a0` | `b6fe730a8d8c36e60265958a6daadc62daaaef2882c8d2afc34e8c612f9dfa85` |
| M2a | `a81ec183b3b04271a95a30cf2efcc116c2c63b1eb35c2088f020f7326ea7050b` | `448ca2016c12e77a17d654452c5fe06e4b77b11b00b4bdcdb522e168c6319725` |
| M2b | `c86db64e711b6f4adbf5f9df032b9ea10f5544933e658984c4c0e70345185da3` | `a057c3448ecd4174da92000a05ea9f04138b5622603d63b9bcde883380be24d6` |
| M2c | `ec521fb953e8b0cebb4efbe4da50d3471d28ecf194fedd7c10bb5803b5de03b2` | `ee0b3002fdef0d8c6b019c36b3fa16ea959f4a485d4e2c063f2694a76fd9e618` |

- CRC valid, exact unique file sets: M0 nine, M1 six, M2a six, M2b eight, M2c eight (37 total). No duplicate entries. Product manifest Git blob `7547bd5b9cb44a6af7b7bdd22b8ded25bd53816c`, safety manifest `42959caee7ae82363ca8df8c37050e3a33b827dd`, lockfile `0a46cc8a465d580cdb5e2ad161608f2443f4116f` match tested commit. M1 run.json has legacy minimal schema without layer/staticCheck; other four include those fields and DB parents where applicable. All commit/run/attempt/job/Node identities match. Both exits zero for each; all static logs contain tsc --noEmit.
- TAP exact required names, sequential result numbers, plans, parent names and aggregate summaries: M0 11, M1 24, M2a 15, M2b 42 + parent, M2c 2 + parent. Zero missing/extra/duplicate/fail/skip/cancel/todo. Parent suites and repeated static checks excluded from unique required count. 83 product cases + one static check + 11 safety cases = 95 successful required items.
- Node v22.24.0. DB paths: postgres:16.16@sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8, inspected digests match, actual server_version_num=160016, cleanup/inventory diagnostic present. M0 physical replacement diagnostic present and audit log reports 0 vulnerabilities. Job log results agree with archive outcomes. Test duration sum 5.384119236 s product; 14.545703480 s including safety (not wall clock CI time).
- Artifacts expire 2026-12-23. This permanent record preserves references, hashes and independently checked outcomes, not copies of ZIP bytes. Previous milestone archive checks were not independently evidenced in the earlier chat; this same-commit byte-level review supersedes that gap for Phase 3 acceptance.
- Defined scope only: no external auth, actual ambiguous commit resolution, concurrent role changes, forced termination or daemon failure guarantee. No UI/E2E required; Release Smoke undefined. No PR Quality Gate or merge enforcement yet.

## Acceptance

Owner requested closure. All seven S-01/U-01/I-01–I-05 verified at tested SHA above, safety suite retained after duplicate reduction. Phase 3 Complete. Docs-only closure does not imply a new CI run. Hand off U-02/I-06 and G-01–G-03 to [Phase 4 plan](phase4-plan.md). No workflow, source, dependency or manifest required-set changes in closure.
