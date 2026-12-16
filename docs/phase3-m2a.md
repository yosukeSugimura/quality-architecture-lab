# M2a — HTTP / Port integration

Status: implemented / execution verification pending (2026-12-16). Owner approved M2 plan.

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

Run with pinned Node and locked dependencies: `npm run typecheck`, `npm run test:integration:port`. Existing M1 workflow only runs static/unit; no workflow modification or dispatch in this implementation. Full runner evidence required before marking I-01 Verified or M2a complete. I-03/I-05 remain partial even after M2a passes. M2b/c not started.
