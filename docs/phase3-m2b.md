# M2b — HTTP / real DB integration

Status: Complete — artifact verified / owner accepted (2026-12-16). M2a accepted. Scope I-02/I-03/I-04 only; M2c transaction/zero-row remains separate.

## Isolation and evidence

Use existing startDatabase / VerifiedDatabase and localListener; no Production source or dependency changes. One disposable owned PostgreSQL per suite, sequential child cases. Before each child, restore fixed lab.memberships/resources using a verified physical client transaction; assert exact fixture contents; snapshot all rows in both tables without repository filters. No arbitrary SQL identifiers, external URLs, shared DB, broad deletion, or schema modifications. All deletes limited to fixed tables in this owned DB. Cleanup registered immediately after acquisition; child listener closed before subsequent reset; parent DB cleanup and read-only container/volume inventory comparison. Dedicated quiet runner only. No actual Docker operation performed by this implementation change.

Fixture uses A/B same resource ID with different names, distinct case variants, 1/64-character IDs, different roles for same user across tenants (editor A / viewer B), separate users in same tenant. This makes omitted tenant/user predicates and cross-tenant updates observable. Raw HTTP origin-form paths use node:http with explicit loopback host/port, no proxy/redirect and 3-second abort. Calls observed while delegating to actual repository; fixed expected response and independent full-table state. Valid input updates assert only intended row changes. Invalid input and denial assert all membership/resource rows unchanged. Syntax/content-type asserts zero auth/repository calls.

## Required Case families

| Guarantee | Count | Scope |
| --- | ---: | --- |
| I-02 | 7 | permitted A/B GET and identical nonmember/missing GET/PATCH 404 |
| I-03 | 4 | normalized update, viewer denial incl cross-tenant role, DB CHECK rejection; permitted GET reuses I02 IDs |
| I-04 | 31 | both ID positions and limits, case, JSON shape, trim and Unicode limits, NUL/surrogate, syntax/content-type, duplicate keys |

42 exact required child IDs in manifest, all unique; 39 earlier product cases unchanged. No duplicated policy matrix. Test parent suite groups owned DB lifetime; TAP child names are the expected cases, parent status must also pass, summary count may include parent. Later evidence review must distinguish suite wrapper from case results rather than count-only matching. Whole fixture state comparison is not proof of SQL physical scan behavior. Controlled CHECK failure for invalid membership role is I03-03; transaction failure I05-01 and actual zero-row I05-03 remain M2c.

## Execution and migration

`npm run typecheck` then `npm run test:integration:db` only on dedicated isolated Docker runner with pinned image already available. Existing Phase 2/M0 workflow and all assertions retained until formal migration review and replacement success. The authorized [M2b HTTP Real DB Integration workflow](../.github/workflows/m2b-real-db.yml) is manual, main-only and independent of M0/M1/M2a. No dispatch in this change. M1/M2a historical Evidence unchanged. Actual runtime, typecheck and case results verified below. Required cases defined before execution; no automatic quality gate. M2b completion requires exact case evidence and cleanup success.

## Independent workflow / evidence review

Reuse M2a's artifact design and M0's pinned local image preparation. GitHub-hosted ubuntu-24.04, contents: read, SHA-pinned actions, persist-credentials false, exact Node from .node-version, npm ci --ignore-scripts and configuration drift check. Full typecheck must succeed before Docker preparation; image is read from the existing lab-db.ts export and pulled via local unix socket, and inspected RepoDigests must include its exact SHA-256. Runtime preparation must succeed before npm run test:integration:db. Only startDatabase creates and cleans its owned container; workflow does not run arbitrary Docker commands or perform broad cleanup. No external DB, deployment, migration, secrets or cloud permissions. Registry/image downloads and CI artifact storage are allowed infrastructure traffic under ADR 0003. Existing M0 workflow retains dependency audit; no new audit step.

The helper registers inventory comparison before startup to cover controlled startup failure as well as normal completion; acquired DB cleanup is still ownership-checked by existing infrastructure. Log the verified PostgreSQL version and successful cleanup/inventory check (no credentials or IDs). Fixture reset asserts actual COMMIT command before marking success. No new dependency or production source change. Forced termination or daemon outage remains outside guaranteed cleanup scope.

Artifact m2b-evidence-<run_id>-<attempt> retains eight files for seven days: required-cases.json, run.json, static.log/static.exit, postgres-image.txt/image-digests.json, integration.tap/integration.exit. run.json identifies layer integration-real-db and parent suite M2b owned real database suite. Preserve actual exit codes through tee and fail on log write failure; no success conversion. If static or runtime fails, DB suite is not attempted; partial evidence is retained after successful preparation unless cancelled. Missing files are not evidence of pass. Source review matched 42 unique required child IDs with source; parent suite name is separate and not in manifest.

Acceptance must independently verify archive digest, expected entries, snapshot and commit/run/attempt identity; static exit and integration exit zero, pinned image digest match, server_version_num=160016. Read nested TAP: require exactly one successful top-level parent suite named M2b owned real database suite, nested plan 1..42 and exact 42 required child names under that parent, no missing/extra/duplicate/fail/skip/cancel/todo, plus successful parent cleanup/inventory diagnostic. Node test aggregate count may include the parent (43 total); do not equate aggregate count to required cases. Other layers in the full manifest are not expected here. Job log and artifact must agree. Manual review only; automated collector/gate is Phase 4. Actual runner and cleanup execution verified below.

## Final evidence / acceptance (2026-12-16)

- [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49807179989), 22:25 JST, tested commit `afc7aec7a051d3975d2b881d149aacb97e26c3ae`, attempt 1, job 153454286019 (real-db), all 12 reported steps successful.
- [Artifact 17003753939](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49807179989/artifacts/17003753939), 4659 bytes, expires 2026-12-23. Downloaded ZIP SHA-256 `ec7bf70900dec80fe7cd9774f8a49a0668b37d25f079fd6c7275ecf786c10df0` matches metadata; CRC valid, exactly eight unique expected entries.
- Manifest Git blob `bd4d0f37cd58ae8c29c5d83006a89d78413f1a5c` matches tested commit; SHA-256 `f52f80b2a46042a915f7821c6a5254e3a8c97fa2c5f02b0b096f834f7641b8ff`. run.json matches commit/run/attempt/job/Node v22.24.0/layer integration-real-db/static check/parent name. Both exits 0; static.log contains tsc --noEmit.
- postgres-image.txt matches pinned postgres:16.16@sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8; image-digests.json includes exact digest. TAP records server_version_num=160016.
- integration.tap SHA-256 `895a2ce1f434047045cc9fa34d5d76d0a74b8814dfa853410910e3bdfa4c51f3`. Exactly 42 expected child names, nested plan 1..42, one successful top-level parent M2b owned real database suite, plan 1..1, aggregate 43 pass; no missing/extra/duplicate/fail/skip/cancel/todo. Cleanup/inventory diagnostic present. 3973.281628 ms. Job log agrees. npm preamble precedes TAP.
- I-02 and I-04 Verified; I-03 Verified with M2a port evidence plus M2b DB cases/shared permitted GET. I-05 remains partial. Owner accepted M2b closure. Historical tested scope only; no proof of forced termination recovery, arbitrary SQL scans, external auth or concurrent role changes. Archive retention limited; identity/checksums/results preserved, not original ZIP. No application or workflow change in closure commit.
