# Phase 2 verification evidence

Status: Initial run passed; pinned rerun and dependency/security review pending.

## Initial run

- [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408), 2026-12-16, commit `7bbfe3fa679d6fddf8c8edd05e0c868e0ca5de0b`.
- Job `153186155005`: success. Node v22.16.0, npm ci added 18 packages, full typecheck success.
- Node test runner: 3 tests, 3 pass, 0 fail, 0 cancelled, 0 skipped, 5441.635851 ms.
- Verified: connection/identity validators, isolated real PostgreSQL startup, HTTP authorization, tenant isolation, constraint rejection and rollback, normal and controlled-failure cleanup.
- [Lockfile artifact](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49727714408/artifacts/16967260574): ZIP SHA-256 `8359f5bd5cfa505d0e1c8635a1dfc42afe38fa04eb164245e038c22e4d61014f`, verified against downloaded bytes.
- Lockfile SHA-256 `e00efa97a855749247fd42ff054168373ac3651fcd31c97c239eec1d2ab34a7e`. 18 dependency entries; registry.npmjs.org HTTPS URLs and SHA-512 integrity present; direct versions match package.json. No hasInstallScript flags. Install scripts disabled. These facts do not establish absence of vulnerabilities.
- Pulled image digest observed in job log: `postgres:16.9@sha256:ddfe3e8713e3ee5b8f286082cb12512488dfbf3f5a1ecb0b74a42e6055af0a5f`. Runner and local startup now share the pinned reference.

## Security review (2026-12-16)

- [PostgreSQL security information](https://www.postgresql.org/support/security/16/) and [16.16 release announcement](https://www.postgresql.org/about/news/postgresql-187-1712-1616-1520-1425-and-19-rc-2-released-3442/): 16.9 predates subsequent security fixes.
- [Node.js security announcements](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases): 22.16.0 predates subsequent security updates to 22.x.
- Keep the tested baseline for reproducibility of the isolated lab only, not a production security baseline. Update to patched supported versions as a separate reviewed change, obtain their actual image digest and rerun verification before claiming safety. No external exposure or shared database use.
- npm advisory scan has not run; direct network access to npm registry is unavailable in the editing environment. Workflow now runs npm audit against the lockfile with moderate severity threshold; reports or service failure must not be ignored. No automatic audit fix.
- Container OS package CVEs and Node runtime advisories are not covered by npm audit. Do not equate passing npm audit with a secure runtime.

## Remaining

Run the manual verification on the new main commit, review all step results including audit, record new run evidence. Resolve runtime security findings separately. Phase 2 remains open until the acceptance decision. Initial run does not verify arbitrary endpoint substitution, startup failure injection, forced termination, unknown commit outcome, all Guarantee IDs, or CI merge enforcement.
