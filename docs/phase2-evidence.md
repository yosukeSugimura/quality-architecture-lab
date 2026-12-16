# Phase 2 verification evidence

Status: Phase 2 Complete (2026-12-16); acceptance limited to minimal implementation and verified baseline.

## Initial run

- [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408), 2026-12-16, commit `7bbfe3fa679d6fddf8c8edd05e0c868e0ca5de0b`.
- Job `153186155005`: success. Node v22.16.0, npm ci added 18 packages, full typecheck success.
- Node test runner: 3 tests, 3 pass, 0 fail, 0 cancelled, 0 skipped, 5441.635851 ms.
- Verified: connection/identity validators, isolated real PostgreSQL startup, HTTP authorization, tenant isolation, constraint rejection and rollback, normal and controlled-failure cleanup.
- [Lockfile artifact](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408/artifacts/16967260574): ZIP SHA-256 `8359f5bd5cfa505d0e1c8635a1dfc42afe38fa04eb164245e038c22e4d61014f`, verified against downloaded bytes.
- Lockfile SHA-256 `e00efa97a855749247fd42ff054168373ac3651fcd31c97c239eec1d2ab34a7e`. 18 dependency entries; registry.npmjs.org HTTPS URLs and SHA-512 integrity present; direct versions match package.json. No hasInstallScript flags. Install scripts disabled. These facts do not establish absence of vulnerabilities.
- Pulled image digest observed in job log: `postgres:16.9@sha256:ddfe3e8713e3ee5b8f286082cb12512488dfbf3f5a1ecb0b74a42e6055af0a5f`. This was the previous baseline; superseded by the 16.16 reference below.

## Pinned rerun (previous runtime)

- [Run #2](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49731177022), 2026-12-16, commit `568a7389181428363cff757cb02d8d1139f5614a`, job `153197387746`: success.
- Fixed lockfile: npm ci installed 18 packages; lockfile unchanged; npm audit reported 0 vulnerabilities; full typecheck passed.
- PostgreSQL 16.9 image digest matched the initial run. All 3 tests passed, 0 failed/cancelled/skipped, 4749.654062 ms.
- Artifact ID 16968435963; ZIP digest sha256:c6e09e8fa9299cd75521ef11e765d8d97dfc73b888d1cd5cc44c423d4dbd3096 (GitHub metadata; archive not independently downloaded for this run).
- DEP0169 url.parse() deprecation warning observed; originating dependency not established.

## Security review (2026-12-16)

- [PostgreSQL security information](https://www.postgresql.org/support/security/16/) and [16.16 release announcement](https://www.postgresql.org/about/news/postgresql-187-1712-1616-1520-1425-and-19-rc-2-released-3442/): 16.9 predates subsequent security fixes.
- [Node.js security announcements](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases): 22.16.0 predates subsequent security updates to 22.x.
- Updated Node.js to [22.24.0 LTS (2026-12-09 security release)](https://nodejs.org/ko/blog/release/v22.24.0) and PostgreSQL to 16.16. Same major versions; no API contract, SQL, schema, auth or cleanup changes. No existing database migration: every run starts an empty owned container.
- [Docker Official Image 16.16 index](https://hub.docker.com/layers/library/postgres/16.16/images/sha256-93ae0bbaa24901043cb60b584589bc6b899e162bce714b9a78b2d4db5bbce11a): `postgres:16.16@sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8`. Published index digest verified from official image listing; actual pull and server version confirmed in Run #3.
- package.json, .node-version and lockfile root engines now agree. All 18 resolved dependency entries, integrity values and dependency versions unchanged. TypeScript and pg remain fixed; runtime compatibility within the baseline verification scope demonstrated by Run #3, including full typecheck. Broader contracts remain Phase 3.
- npm audit on Run #2 reported zero vulnerabilities at execution time. Run #3 also reported zero vulnerabilities with the same resolved dependencies. No automatic audit fix.
- Container OS package CVEs and Node runtime advisories are not covered by npm audit. Do not equate passing npm audit with a secure runtime.

## Final runtime verification — Run #3

- [Run #3](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49733139083), 2026-12-16 15:14–15:15 JST (job log timestamps), commit `e6af6a8e753e3c05cbbd8d315bd7139e900a1f95`, job `153203781794`.
- Run/job completed successfully; all 12 reported steps succeeded, including npm ci, audit, full typecheck, Docker pull, HTTP/DB verification and artifact upload. No skipped mandatory step.
- Node v22.24.0; 18 installed packages; exact version assertion and unchanged package.json/lockfile/.node-version check passed; npm audit: 0 vulnerabilities at execution time.
- Image digest `sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8`; DB readback `server_version_num=160016`.
- TAP: 3 tests, 3 pass, 0 fail, 0 cancelled, 0 skipped, 3996.043741 ms (test runner duration, not total job duration).
- Tests: fail-closed binding/identity validators; isolated real DB startup/HTTP boundaries/tenant isolation/constraint failure/normal cleanup; cleanup after controlled failure in an owned DB scope. Independent SQL compares fixture rows; container ID lists before/after are checked. Volume deletion is requested by docker rm -v but volumes were not independently enumerated.
- [Artifact](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49733139083/artifacts/16968278589), ID 16968278589, ZIP digest `sha256:8586ad5ebd773029e9fc473f5939c3fc5ea88231d4c291b974c911279b4c2641`, expires 2026-12-23. Metadata reviewed; archive not independently downloaded for this run.
- DEP0040 (punycode), DEP0169 (url.parse) warnings observed; origin not independently traced. Non-blocking for this baseline, not evidence of absence of security defects.

## Acceptance and limitations

Phase 2 accepted by owner instruction on 2026-12-16. Minimal implementation, pinned runtime/dependencies, representative real-DB verification and controlled cleanup are established. This is not production readiness, a full security assessment, or all Guarantee IDs verified. The test runner exercises injected auth, not the interactive lab entrypoint. Actual endpoint substitution, connection replacement after the initial identity check, ambient PG environment handling, startup-failure/cancellation paths and independent volume inventory are not demonstrated; address safety gaps in Phase 3 before expanding real-DB verification. Unknown commit outcome is to be tested at the port boundary; actual outcome determination remains out of scope. No CI merge enforcement or container OS CVE scan. See [Phase 3 plan](phase3-plan.md).

Run #1/#2 are historical evidence for previous code/runtime. Only Run #3 supports the updated baseline. No new application or workflow execution was performed for the documentation-only closure.
