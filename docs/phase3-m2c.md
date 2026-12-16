# M2c — Transaction / Failure Path

Status: implemented / execution verification pending (2026-12-16). M2b accepted. Remaining I-05 real DB scope only.

## Required cases

| ID | Contract | Assertions |
| --- | --- | --- |
| I05-01 | C-08 | Real owned DB CHECK constraint rejects UPDATE with SQLSTATE 23514; HTTP 500 INTERNAL_ERROR exact body; one update call, successful ROLLBACK, failed client discarded, full membership/resource state unchanged; explicit subsequent independent PATCH succeeds and commits only target row |
| I05-03-db | C-02/C-08 | Real repository update of resource existing only in other tenant returns missing; actual UPDATE rowCount=0; ROLLBACK; full state unchanged; HTTP 404 mapping covered by existing I05-03-http |

Use existing realDbSuite in a separate owned disposable DB. Its helper now accepts a fixed milestone label and an optional Repository delegate for actual transaction observation; M2b default behavior remains unchanged. No new dependency or Production source change. The constraint is fixed SQL on lab.resources in the owned DB, retained until whole DB cleanup; fixture restoration uses names that satisfy it. No shared DB, arbitrary connection, external service or race injection. Sequential children and parent ownership/inventory checks. Constraint failure demonstrates successful explicit rollback and state preservation, not rollback after a successful write or arbitrary DB failure. The recovery request is deliberate, not a retry. Actual ambiguous commit reproduction is out of scope; M2a covers unknown outcome at port boundary.

Transaction observer wraps only verified physical clients, delegates actual queries and releases, records operation/command/rowCount or SQLSTATE and discard flag; never query values or credentials. It does not synthesize a database outcome. Expected command tags and row counts are asserted separately from independent SQL snapshot. Test seam supports the repository's promise-based string/values query form only, not arbitrary pg overloads. No claim about physical scan behavior.

## Execution

`npm run typecheck` and `npm run test:integration:db-failure` on the explicitly selected isolated Docker runner with pinned runtime. No workflow modification or dispatch in this implementation. Existing M2b workflow and case scope unchanged; M2c uses layer integration-real-db-failure to distinguish its two required children from M2b's 42. Parent M2c owned transaction failure suite must pass independently; cleanup diagnostic and runtime version required. Manifest has 83 product cases + one static check; earlier 81 case entries unchanged. Source review matched both IDs and names. Actual typecheck/runtime pending; no new Verified status. Existing Phase 2/M0 representative assertions retained until replacement passes and M3 migration review. Full current-commit evidence and historical scope must remain distinguishable.
