# Phase 3 M2 — Integration implementation plan

Status: M2a Complete; M2b Complete; M2c Complete; M3 Complete (2026-12-16). Prerequisites: M0 and M1 Complete, see [M0](phase3-m0.md) and [M1](phase3-m1.md).

## Objective and boundaries

Implement I-01–I-05 from the approved [mapping](guarantee-mapping.md) and C-01–C-08 from the [contract](product-contract.md). Current source reviewed at `72b9922fd6d9b32873af190bb285b1415b987ebf`: http.ts parses JSON/content-type before auth; execute orders auth, IDs, membership, existence, policy, semantic input, update; postgres.ts scopes membership/resource SQL and handles transactions. Use these as implementation evidence, not a replacement for the contract. U-01 already covers policy matrix; do not repeat every invalid role/action in integration. No new framework, browser, shared DB, external auth or deployment.

## Execution decomposition

| Suite / proposed source | Boundary | Dependencies |
| --- | --- | --- |
| tests/integration/http-auth.test.ts | actual loopback HTTP + use case + observed Repository/Auth ports | node:test, no DB/Docker |
| tests/integration/resources.test.ts | actual HTTP + repository + owned real PostgreSQL | existing startDatabase / VerifiedDatabase |
| tests/integration/failure.test.ts | HTTP + injected repository outcomes | node:test, no DB/Docker |
| tests/integration/database-failure.test.ts | real repository transaction and controlled DB failures | same owned DB mechanism |

Use typed helpers under tests/support only where shared: loopback request/listener, repository observation, fixture/reset/readback. Typecheck all TS. Prefer one owned DB per sequential DB suite with explicit per-case fixture restoration and independent SQL before/after; use separate owned DB if failure injection cannot be reliably undone. No concurrent mutation of same fixture. Keep reset within fixed lab tables, verified connection; no arbitrary table/database identifiers or DROP DATABASE. Inventory checks on dedicated runner only; preserve cleanup on assertion/setup failure. Use t.after or try/finally registered immediately after acquisition, close HTTP before pool/container. No real tokens or secret logs.

## Required case design (IDs to be finalized in manifest before execution)

| Guarantee / ID family | Concrete cases | Evidence / boundary |
| --- | --- | --- |
| I01-01 | unauthenticated plain request and spoofed headers/query/body | 401 exact body, repository call count zero; syntactically valid PATCH |
| I01-02 | auth unavailable and thrown exception | 500 exact body, no repository calls, no synthetic secret in response |
| I01-03/04/05 | authenticated viewer spoofing header/query/body independently | 403 or contract-consistent refusal, actual viewer membership argument, update count zero; use valid PATCH name with extra fields for body case |
| I02-01/02 | viewer A GET same=Alpha; editor A GET same=Alpha and editor B GET same=Beta (separate suffix IDs) | exact response and fixture unchanged; membership must use both tenant/user; include user with different roles across A/B or same tenant viewer/editor to expose omitted predicate |
| I02-03/04/05/06 | nonmember GET/PATCH vs member requesting resource only in other tenant GET/PATCH | identical 404 body, all resource and membership rows unchanged per case |
| I03-01 | editor A PATCH normalized value | exact id/name, independent all-row before/after; only target row changes |
| I03-02 | viewer PATCH denied | exact 403 and all rows unchanged |
| I03-03 | invalid role rejected by DB CHECK | SQLSTATE 23514, independent membership state unchanged |
| I03-04 | unknown role injected at repository port | HTTP 403, no update, representative value only |
| I04-01 | each ID position invalid: empty, 65 ASCII, non-ASCII, encoded slash/newline, malformed percent escape | 400 exact body, unchanged all rows; raw HTTP path helper for encodings that fetch might normalize |
| I04-02 | valid 1/64 ASCII IDs and case-sensitive IDs | fixtures with distinct case/length; expected exact target data, no implicit case normalization |
| I04-03 | JSON null/array, absent name, wrong type, unknown field | 400 exact body, unchanged all rows |
| I04-04 | normalized empty/101 codepoints; valid 1/100 codepoints (astral characters) | invalid unchanged; valid response and stored value match expected normalized string, only target changed |
| I04-05 | NUL and isolated surrogate | 400 exact body, unchanged all rows |
| I04-06/07 | malformed JSON / non-JSON Content-Type | real HTTP parsing, 400 before auth; auth and repo call counts zero; preserve real DB state via observed delegating repo or independent readback on owned DB, do not duplicate HTTP test |
| I04-08 | duplicate name keys valid final / invalid final | real HTTP raw body; last value validated, valid target-only update, invalid all rows unchanged |
| I05-01 | owned DB constraint rejection in UPDATE | 500 exact code, independent all-row readback unchanged; demonstrate actual rollback with a subsequent valid operation on isolated fixture (no unrelated retry) |
| I05-02 | repository returns unknown commit outcome | HTTP 500 UPDATE_OUTCOME_UNKNOWN, update called once, no retry, no assertion of actual commit state |
| I05-03 | real repository update of absent row, plus HTTP mapping of missing from injected port after existing read | actual rowCount=0 result missing and no state change; HTTP 404 exact body, one update call. No racing external deletion |
| I05-04 | membership/read exception with synthetic sensitive marker | HTTP 500 INTERNAL_ERROR, no marker in body, update not reached |

For every multi-value family split concrete independent cases with stable suffix IDs in the reviewed manifest. Prefer data-driven declarations for homogeneous boundary values with explicit expected results; do not generate expectations from test outputs or current production functions. The number of cases is an outcome of the contract, not a target. Case sources/Guarantee mapping and required IDs finalized during implementation before execution. Existing M1 manifest content preserved; extend with M2 cases and explicit layer/job responsibility. Historical M1 snapshot remains linked to tested commit.

## Reuse / migration of existing checks

| Phase 2/M0 assertion | Destination | Action |
| --- | --- | --- |
| unauthenticated 401 | I01-01 | transfer to observed HTTP test |
| viewer header spoof 403 | I01-03 | transfer, add call evidence |
| A/B same ID GET | I02-01/02 | transfer, extend editor A |
| missing membership / other-tenant-only GET and PATCH | I02-03–06 | transfer, complete missing parity |
| viewer rejection and normalized update + all-row readback | I03-01/02 | transfer, isolate state per case |
| malformed JSON and blank name | I04-06/04 | transfer, complete inputs |
| real constraint rejection and unchanged rows | I05-01 | transfer, extend recovery evidence |
| version check, real physical replacement, validators, ownership, startup abort and cleanup | M0 infrastructure | retain as separate safety suite, not product Guarantee IDs |

Keep existing phase2 verification path unchanged until replacement has passed and exact assertion inventory is reconciled. Temporary overlap during migration is explicit; after successful replacement, remove duplicate product assertions from the old suite (not safety checks), update local docs and runner command in separately approved workflow change. Do not rewrite historical evidence.

## Implementation sequence

1. M2a: typed loopback helper and observed port tests (I-01, I03-04, I05-02/03 HTTP, I05-04). Use real HTTP adapter and application; no Docker. Use exact fixed expected bodies and counts, not production-derived expectations.
2. M2b: real DB fixture helpers and I-02/I-03/I-04, including membership predicate and raw path cases. SQL state checks include memberships/resources independently, compare all relevant rows per case. For I04-06/07 use observed delegate around actual repo to observe calls without adding a duplicate case.
3. M2c: I-05 real constraint/zero-row paths and cleanup, finalize manifest names and mapping, review no duplicate policy tests or shared environment operations. Run typecheck and focused suites only in explicitly permitted isolated environment.
4. M3 handoff: independent Integration workflow with separate no-DB and real-DB execution units as useful, fixed runner/Node/image/lockfile, preserved exit codes and run/commit/attempt/manifest evidence. Workflow creation/execution requires explicit instruction; no automatic PR gate or deployment. Existing M1 workflow stays independent. M2 complete only after actual case evidence and migration review, not after implementation alone.

## Acceptance

All I-01–I-05 required concrete IDs reviewed before execution and mapped to source/results; no missing/extra/duplicate/fail/skip/cancel/todo. Exact HTTP contract assertions; independent DB before/after; failure outcome and retry boundaries; safety cleanup verified. M1 remains unchanged and is revalidated when test/source changes require it. M0 safety cases preserved. No expansion into actual uncertain commit resolution, concurrent role changes, external auth, E2E or G-01–G-03. Any discovered contract ambiguity is reviewed before encoding expectation. This document is a plan, not implementation or execution evidence.

M2a owner approved and complete: [final evidence and required IDs](phase3-m2a.md). M2b complete: [final evidence](phase3-m2b.md). M2c complete: [final evidence](phase3-m2c.md); same-commit verification and migration review remain M3. All milestone-specific product cases passed; this is not Phase 3 closure.

M3 migration implementation and exact retained safety set: [M3 review](phase3-m3.md). Same-commit runtime evidence remains pending.

M3 final same-commit verification and migration accepted. See [M3 final evidence](phase3-m3.md).
