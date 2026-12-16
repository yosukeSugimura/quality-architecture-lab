# M2b — HTTP / real DB integration

Status: implemented / execution verification pending (2026-12-16). M2a accepted. Scope I-02/I-03/I-04 only; M2c transaction/zero-row remains separate.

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

`npm run typecheck` then `npm run test:integration:db` only on dedicated isolated Docker runner with pinned image already available. Existing Phase 2/M0 workflow and all assertions retained until formal migration review and replacement success. No new workflow, no dispatch in this change. M1/M2a historical Evidence unchanged. Actual runtime, typecheck and case results are pending. Required cases defined before execution; no automatic quality gate. M2b completion requires exact case evidence and cleanup success.
