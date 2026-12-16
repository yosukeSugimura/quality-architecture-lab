# Phase 2 verification evidence

Status: Initial and pinned runs passed on previous runtime; security update committed, new runtime verification pending.

## Initial run

- [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408), 2026-12-16, commit `7bbfe3fa679d6fddf8c8edd05e0c868e0ca5de0b`.
- Job `153186155005`: success. Node v22.16.0, npm ci added 18 packages, full typecheck success.
- Node test runner: 3 tests, 3 pass, 0 fail, 0 cancelled, 0 skipped, 5441.635851 ms.
- Verified: connection/identity validators, isolated real PostgreSQL startup, HTTP authorization, tenant isolation, constraint rejection and rollback, normal and controlled-failure cleanup.
- [Lockfile artifact](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408/artifacts/16967260574): ZIP SHA-256 `8359f5bd5cfa505d0e1c8635a1dfc42afe38fa04eb164245e038c22e4d61014f`, verified against downloaded bytes.
- Lockfile SHA-256 `e00efa97a855749247fd42ff054168373ac3651fcd31c97c239eec1d2ab34a7e`. 18 dependency entries; registry.npmjs.org HTTPS URLs and SHA-512 integrity present; direct versions match package.json. No hasInstallScript flags. Install scripts disabled. These facts do not establish absence of vulnerabilities.
- Pulled image digest observed in job log: `postgres:16.9@sha256:ddfe3e8713e3ee5b8f286082cb12512488dfbf3f5a1ecb0b74a42e6055af0a5f`. Runner and local startup now share the pinned reference.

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
- [Docker Official Image 16.16 index](https://hub.docker.com/layers/library/postgres/16.16/images/sha256-93ae0bbaa24901043cb60b584589bc6b899e162bce714b9a78b2d4db5bbce11a): `postgres:16.16@sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8`. Published index digest verified from official image listing; actual pull on the new commit not yet executed.
- package.json, .node-version and lockfile root engines now agree. All 18 resolved dependency entries, integrity values and dependency versions unchanged. TypeScript and pg remain fixed; runtime API compatibility is expected, not yet demonstrated. Existing type definitions remain sufficient candidates; full typecheck required.
- npm audit on Run #2 reported zero vulnerabilities at execution time. Repeat on the updated runtime with the same lockfile. No automatic audit fix.
- Container OS package CVEs and Node runtime advisories are not covered by npm audit. Do not equate passing npm audit with a secure runtime.

## Remaining

Run a new manual dispatch on the updated main (not rerun of Run #2), review all steps including exact Node version, PostgreSQL server_version_num=160016, image digest, audit and cleanup, then record evidence. Container OS CVEs and completeness of security fixes remain outside npm audit. Phase 2 remains open until the acceptance decision. Initial run does not verify arbitrary endpoint substitution, startup failure injection, forced termination, unknown commit outcome, all Guarantee IDs, or CI merge enforcement.
