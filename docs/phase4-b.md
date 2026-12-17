# Phase 4 B — G-02 / G-03 / I-06

Status: Complete — I-06 Verified (2026-12-17). Existing CI unchanged. G-01 untouched. Collector validates extracted files against trusted scope, exact identity, independent job outcome, transport status, manifest bytes, exits, bounded UTF-8 TAP, runtime and cleanup diagnostics; CLI emits bounded fixed-code JSON/Markdown and nonzero exit on failure. Scope plan wiring from reviewed checkout and actual CI needs/download outcomes remains C; current CLI consumes trusted invocation config, never artifact-provided plan. Static-only scope and producer normalization in C. No ZIP parser: transport/extraction validation belongs to pinned artifact action in C. No real DB or network in I-06. Existing 18 U-02 entries preserved, 26 I-06 cases added. Fixed-runtime I-06 execution including actual flat/nested Node reporter subprocesses verified; historical Product/Safety archive compatibility and actual CI enforcement remain separate. Run npm run typecheck and npm run test:integration:gate. Review failure codes, exact TAP grammar and actual archived Product/Safety reports in C. No dependency changes.

| ID | Behavior |
| --- | --- |
| I06-01 | valid flat report and CLI exit zero |
| I06-02 | missing artifact file fails |
| I06-03 | unexpected artifact file fails |
| I06-04 | manifest mismatch fails |
| I06-05 | wrong execution identity fails |
| I06-06 | runner exit malformed or nonzero fails |
| I06-07 | independent job failure skip cancellation fails |
| I06-08 | transport failure fails |
| I06-09 | truncated report fails |
| I06-10 | unexpected report result fails |
| I06-11 | skip or todo directive fails |
| I06-12 | duplicate result fails |
| I06-13 | missing result with forged summary fails |
| I06-14 | static failure blocks collection |
| I06-15 | invalid UTF8 fails |
| I06-16 | oversized report fails |
| I06-17 | failed result and forged pass totals fail |
| I06-18 | valid nested DB evidence passes |
| I06-19 | failed parent rejects DB evidence |
| I06-20 | wrong runtime or missing cleanup fails |
| I06-21 | wrong lockfile fails |
| I06-22 | diagnostics and CLI failure do not echo raw input |
| I06-23 | symlink evidence rejected |
| I06-24 | output write failure returns nonzero |
| I06-25 | malformed TAP plan or numbering fails |
| I06-26 | actual Node TAP flat and nested subprocess reports |

## Review and independent execution

Fixed flat subtest header handling, nested parent duration YAML, dangling subtest plan, exact exit syntax and report-name validation. I06-26 runs real node:test subprocesses with synthetic cases, not Docker; actual archived report compatibility remains to be confirmed. Existing U-02 entries unchanged. Independent [Phase 4 B Gate Integration](../.github/workflows/phase4-b-gate-integration.yml) manual main-only, pinned Node and actions, read-only, static first, no Docker/DB. Artifact phase4-b-evidence-<run_id>-<attempt>, six files (required-gate-cases.json, run.json, static.log/static.exit, integration.tap/integration.exit), 7 days. Acceptance: all 26 exact gate-integration names, plan 1..26, zero failure/skip/cancel/todo, both exits 0, actual ZIP digest/CRC, exact manifest blob, trusted identity and independent successful job. No workflow dispatched. C owns trusted scope plan, actual transport and static-only integration. No enforcement claim.

## Run #1 failure and correction (2026-12-17)

[Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50010411286), job 154158389790, tested commit `53671007271eb714aba751ce7751a2ff5749520b`: Node v22.24.0 and full typecheck passed, I-06 21/26 pass, 5 fail (01/07/08/18/26), artifact upload succeeded. Log evidence shows INVALID_REPORT for valid flat and nested reports; 07/08 fail their positive control. YAML diagnostic keys are at the same indentation as the markers, not deeper. Correct collector grammar without changing success criteria; reject dedented fields, structural markers and embedded TAP result/plan lines; extend existing I06-25 with malformed YAML checks. All 26 case names and manifest unchanged. Fixed-runtime rerun required; historical failed run remains evidence, not acceptance. No workflow changes or dispatch.

## Run #2 reproduction and correction (2026-12-17)

[Run #2](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50015033161), job 154173917494, commit `d84de3c515be7a723aaecbfbd8fe3e8ccdefe041`: typecheck passed, 25/26 I-06 pass, only I06-26 INVALID_REPORT. Locally reconstructed exact four source files and verified Git blob SHAs against GitHub: collector ce88d7d12e60ca35ba8c203efc3df2e2591826dc, CLI 468e6fe2c3e28d0f2f443b573a4088e60e076f0d, decision ae0e2484ce9eb36b49c71720224099a2d47b0cd9, integration test 1361efd5e1a47dcf145331b7fce0d606027d917f. Local Node v22.16.0 (not pinned v22.24.0), same test command, no DB/network. Before patch 25/26, I06-26 alone fails; TAP log SHA-256 1beff66d37e3833ddd05a49f2c9f5f961741d026f7d8fc62f44ac7ce9322f81a. Separate minimal reproduction: inherited NODE_TEST_CONTEXT=child-v8 causes node:test recursive warning, exit 0 and empty stdout. Remove only this key from copied child environment; assert actual TAP header. After patch 26/26, fail/skip/cancel/todo 0, exit 0, 739.613881 ms, TAP log SHA-256 3defec979b60d85943cbfffe370fc2a66b9c6161cd14ffce8816c63512e6e4bd; tested patched test blob bd0e38f273709c2d0f248e68252c91ec8499faa7. Collector/CLI/decision unchanged. Local test execution is not pinned-runtime CI or full repository typecheck evidence. No workflow dispatched; independent B rerun and archive acceptance remain required.

## Final evidence — Run #3 (2026-12-17)

- Tested commit `f6ec7cc28e9ff6395de409f72d4df2e82dd17eb8`; [Run #3](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50028205978), attempt 1, job 154218863753 `gate-integration`, success. Node v22.24.0, full typecheck passed, all 26 I-06 passed (420.360204 ms), fail/skip/cancel/todo zero, including I06-26.
- [Artifact 17103906300](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50028205978/artifacts/17103906300), 3204 bytes, expires 2026-12-24 10:09:35 UTC. Actual ZIP independently read with Python: SHA-256 `56f8487b1d8ca2954e7ef79b6f9a9c2a46e4d0d2b47a94e3ccc206cc9752d929`, matches metadata; CRC valid; exact six unique entries; manifest Git blob `e17f0b13a9d25e2b4c7ad886667288b96f474c6e`; run identity exact; both exits zero; static log contains tsc --noEmit.
- TAP SHA-256 `acd405dfbb12a1f29d286d5c01c907a58bd0431547577b862e50e35baec0e0db`; sequential results 1–26, exact manifest names, plan 1..26, no missing/extra/duplicate, no failed/skip/todo directive or bailout. Log and independent artifact agree. Original ZIP retained by GitHub until expiry; permanent record contains references/hashes.
- I-06 Verified in Milestone B tooling scope; owner requested closure. Actual Product/Safety archive compatibility, normalized producer schema and trusted CI scope wiring are C work; no merge enforcement claim. G-01 and historical U-02 evidence unchanged.
