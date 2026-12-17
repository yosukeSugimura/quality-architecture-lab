# Phase 4 B — G-02 / G-03 / I-06

Status: initial implementation / execution pending. No CI changes. G-01 untouched. Collector validates extracted files against trusted scope, exact identity, independent job outcome, transport status, manifest bytes, exits, bounded UTF-8 TAP, runtime and cleanup diagnostics; CLI emits bounded fixed-code JSON/Markdown and nonzero exit on failure. Scope plan wiring from reviewed checkout and actual CI needs/download outcomes remains C; current CLI consumes trusted invocation config, never artifact-provided plan. Static-only scope and producer normalization in C. No ZIP parser: transport/extraction validation belongs to pinned artifact action in C. No real DB or network in I-06. Existing 18 U-02 entries preserved, 25 I-06 cases added. Actual reporter compatibility and full fixed-runtime execution are pending; synthetic fixtures do not prove actual CI enforcement. Run npm run typecheck and npm run test:integration:gate. Review failure codes, exact TAP grammar and actual archived reports before acceptance. No dependency changes.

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
