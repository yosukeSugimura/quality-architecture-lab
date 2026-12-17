# Phase 4 A — G-01 / U-02

Status: Complete — independent evidence verified / owner accepted (2026-12-17). Owner approved Milestone A only. G-02/G-03, I-06 and CI/merge control are out of scope.

## Decision contract

`decide(expected: unknown, observed: unknown): Decision` is pure and accepts JSON-like arrays. A nonempty reviewed unique ID set and exactly one valid pass observation per ID are required. IDs use ASCII letters/digits/underscore/hyphen, 1–128 characters, beginning alphanumeric, sufficient for existing IDs. Records have exactly two own data properties (id/status); status is pass/fail/skip/cancelled/invalid. Reject malformed arrays/records, empty or duplicate expected sets, missing/duplicate/unexpected results and any non-pass. No coercion, no I/O, no environment or clock dependence. Unknown values and IDs are not echoed; reason codes are fixed, known IDs only from reviewed expected set. Deduplicate diagnostics by code/ID and sort deterministically. Invalid expected set returns plan errors before inspecting observations. Malformed result can also cause missing required ID. JSON-like data is the input boundary; adversarial executable proxies/array accessors and resource exhaustion are not a security guarantee here. Collector must validate actual files, trust and identity; G-03 handles final safe diagnostic projection.

## Required Case set

| ID | Required behavior |
| --- | --- |
| U02-01 | exact successful set passes regardless of order |
| U02-02 | missing required result fails |
| U02-02-empty | empty observations fail |
| U02-03 | duplicate result fails even when both pass |
| U02-04 | unexpected result fails without echoing unknown ID |
| U02-04-replacement | equal counts do not hide missing and unexpected |
| U02-05-fail | failed result fails |
| U02-05-skip | skipped result fails |
| U02-05-cancelled | cancelled result fails |
| U02-05-invalid | invalid status fails |
| U02-06-status | unknown status fails without echoing value |
| U02-06-shape | malformed record fails despite complete valid set |
| U02-06-accessor | accessor record rejected without invocation |
| U02-06-container | nonarray observations fail |
| U02-07-empty | empty expected set fails |
| U02-07-duplicate | duplicate expected ID fails |
| U02-07-invalid | malformed expected set fails |
| U02-08 | multiple reasons deterministic without input mutation |

18 required cases, separate gate-self-test manifest. Existing 83 Product cases, 11 Safety cases and Static check unchanged. Representative malformed shapes share a failure-class case; no permutations. Exact result/reason assertions including order independence and frozen inputs. No report parsing, process exit, GitHub API or merge enforcement in this milestone.

## Review and execution

Source/manifest names and IDs checked before commit. Existing test:unit stays scoped to authorization so existing M1 Evidence remains compatible. New test:unit:gate runs only U-02. Strict TS includes gate code. No dependency/lockfile changes, no application source changes, no CI or branch protection changes. Run npm run typecheck and npm run test:unit:gate with pinned Node 22.24.0 and locked dependencies. Actual execution and independent Evidence verification completed below. Phase 3 historical baseline unchanged; full current-commit validation remains Phase 4 exit requirement. No new workflow dispatched.

## Independent verification workflow

[Phase 4 A Gate Unit](../.github/workflows/phase4-a-gate-unit.yml) is manual and main-only. Reuses M1 pinned checkout/setup/upload actions, ubuntu-24.04, fixed Node via .node-version, npm ci --ignore-scripts, lock/config drift check, contents: read, and no persisted checkout credentials. Full typecheck must pass before npm run test:unit:gate; unlike historical M1, static failure stops unit execution. Both command and tee failures fail the step. No Docker/DB, external business service, deploy, secrets or branch protection change. Partial evidence retained after successful preparation unless cancelled. Six expected files on success: required-gate-cases.json, run.json, static.log, static.exit, unit.tap, unit.exit. Artifact phase4-a-evidence-<run_id>-<attempt>, retention 7 days. run.json includes commit/runId/attempt/job/node/layer gate-unit/staticCheck STATIC-TYPECHECK. Acceptance requires actual ZIP digest/CRC, exact file set, manifest Git blob, trusted run identity, both exits zero, typecheck output, exactly 18 manifest-matched top-level TAP results, plan 1..18, all pass with zero fail/skip/cancel/todo, no missing/extra/duplicate, successful independent job conclusion. No parent suite. Static is existing check, not another U-02 case. Manual review only; no automated gate or dispatch in this change.

## Final evidence (2026-12-17)

- Tested commit `a96cee493210aa564859e5c60cc93ec817165de5`, [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49942193059), attempt 1, job 153932818765 (gate-unit). All eleven steps succeeded. Node v22.24.0; tsc --noEmit passed.
- [Artifact 17063529906](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49942193059/artifacts/17063529906), 2361 bytes, expires 2026-12-24 00:32:17 UTC. Actual ZIP bytes independently inspected with Python zipfile/hashlib: SHA-256 `9828fda0daa4c214f863e5a8e5d7411aa804bb5003a23bdaa23e70f0d70824dc` matches GitHub metadata, CRC valid, exact six unique entries. Manifest Git blob `9c6edd2242e68e48da8bfcca7908a75e40380b96` matches tested commit. run.json exactly matches expected commit/run/attempt/job/Node/layer/staticCheck. Both exit files contain zero; static log contains tsc --noEmit.
- TAP SHA-256 `6dad8609ee7b92d925f027d6e4939310f6facd44da9cf29fef12778943c0f3c7`; 18 exact manifest names, sequential numbering and plan 1..18, 18 pass, zero fail/cancelled/skipped/todo; no missing/extra/duplicate; no failing result or skip/todo directive. Duration 151.568326 ms. Job log independently agrees. Archive references/hashes are preserved, not original ZIP in Git.
- U-02 Verified, G-01 pure decision contract accepted in defined JSON-like input scope. Owner requested closure. G-02/G-03/I-06 and actual CI merge enforcement remain outside A. Existing Product/Safety manifests and workflows unchanged. Phase 4 full same-commit acceptance still required.
