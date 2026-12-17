# Phase 4 B — G-02 / G-03 / I-06

Status: source review and independent manual workflow ready / execution pending. Existing CI unchanged. G-01 untouched. Collector validates extracted files against trusted scope, exact identity, independent job outcome, transport status, manifest bytes, exits, bounded UTF-8 TAP, runtime and cleanup diagnostics; CLI emits bounded fixed-code JSON/Markdown and nonzero exit on failure. Scope plan wiring from reviewed checkout and actual CI needs/download outcomes remains C; current CLI consumes trusted invocation config, never artifact-provided plan. Static-only scope and producer normalization in C. No ZIP parser: transport/extraction validation belongs to pinned artifact action in C. No real DB or network in I-06. Existing 18 U-02 entries preserved, 26 I-06 cases added. Actual reporter compatibility and full fixed-runtime execution are pending; synthetic fixtures do not prove actual CI enforcement. Run npm run typecheck and npm run test:integration:gate. Review failure codes, exact TAP grammar and actual archived reports before acceptance. No dependency changes.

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
