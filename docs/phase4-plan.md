# Phase 4 — Quality Gate / CI Evidence

Status: Owner approved / A/B Complete / C Complete / D Complete — Phase 4 Complete (2026-12-17). Baseline: [Phase 3 final evidence](phase3-m3.md), tested SHA `e2e4cdd459bd5738b5b19a8bd964fe8639257bbe`. 95 required items, all verified. This plan is not an execution or enforcement claim.

## Objective and scope

Prevent passing a PR when any required verification is missing, skipped, failed, malformed, associated with a different run/commit/attempt or otherwise unverified. Make diagnosis actionable without leaking raw report contents. Reuse Node/TypeScript/node:test, exact manifests, pinned runtime, isolated DB helpers and existing commands. No new test framework, external service, database for results, dashboard, deployment, release smoke, or browser E2E. Avoid rewriting product tests. Do not implement a general TAP parser or distributed collector beyond the actual supported runner format.

## Responsibilities and boundaries

| Contract | Responsibility | Inputs | Outputs | Verification |
| --- | --- | --- | --- | --- |
| G-01 | Pure decision | Reviewed expected IDs and normalized observed results; no I/O or GitHub APIs | pass/fail and stable reason codes for missing/duplicate/unexpected/invalid/non-pass | U-02 |
| G-02 | Collection and validation | Trusted CI context, independent job outcomes, runner exits, manifests, report files, artifact identity | Validated normalized results or collection failure (never fabricate pass) | I-06 |
| G-03 | Diagnostic projection | G-01/G-02 reason codes and trusted IDs/context | Structured result JSON, bounded Markdown summary, nonzero CLI exit on failure | I-06 |

U-02 and I-06 are Guarantee IDs, not new Product Contracts. U-02 tests only decision semantics with small synthetic sets. I-06 invokes actual collector/CLI on temporary synthetic files and injected job context; no Docker/network. Reuse U-02 evidence instead of repeating its full decision matrix in I-06. Actual CI behavior and merge enforcement are separately verified, not inferred from local tests.

## Minimal proposed shape

`verification/gate/decision.ts`, `collector.ts`, `cli.ts`; tests in `tests/unit/gate.test.ts` and `tests/integration/gate.test.ts`. Add one reviewed execution-scope plan referencing existing product and safety manifests, plus a separate gate-self-test required-case manifest. Expected check IDs are derived from reviewed plans, never observed output. One entry per execution scope, fixed job key, expected report files, layer, optional parent and prerequisite steps; distinguish case IDs, guarantee IDs and job IDs. Use existing TS strict compilation; add verification/gate/**/*.ts to tsconfig only when implemented. Standard fs/crypto/JSON and narrow TAP reader. No class hierarchy or framework.

Normalized record proposal: `{id, status}` with status enum pass/fail/skip/cancelled/invalid; validated scope/job ownership and identity are collector metadata. G-01 rejects empty/duplicate expected sets, unknown status and malformed record, duplicate or unexpected IDs, nonpass and missing; return deterministic reason codes without raw input text. No auto-pass based on counts. G-02 checks report bytes and metadata before emitting records; missing evidence is failure, not skip. G-03 outputs only known IDs, fixed reasons and validated run/commit/attempt/job identifiers; do not echo raw exception, SQL, TAP assertion, arbitrary test name or untrusted string. Unknown IDs represented by safe category/count. No raw reports uploaded by default in new PR path; raw test output must not be copied to summary or final gate artifact. Existing test logs intentionally sanitized by lab code; malicious code writing secrets to runner logs is outside guarantee.

## Milestone A — pure decision (U-02)

Define required case IDs before execution: valid exact set passes; missing (including empty actual), duplicate actual, unexpected, fail, skip, cancelled, invalid/unknown status or shape, empty/duplicate expected set fail. One concrete stable ID per independent failure class; no exhaustive permutation tests. Deterministic diagnostic ordering. No filesystem or CI changes. Run typecheck and focused unit in isolated non-DB path; independently review evidence. Keep gate implementation unverified until tests pass.

## Milestone B — collection and diagnostics (I-06)

Use actual current Phase 3 archives as format reference; test with small synthetic fixtures. Validate exact run/commit/attempt/job (trusted context, not inferred from report), expected manifest bytes/digest against checkout, numeric exits exactly zero, independently supplied job conclusions success, report existence and bounded size, TAP version/plans/numbering/nesting/parent success/counts, exact names/IDs and all required results. Explicitly reject skip/todo/bailout/truncation, duplicate or extra results and unexpected files; support only Node TAP 13 shapes in use, with explicitly recognized npm preamble (prefer direct node command if simplification needed). Static exit and DB runtime/cleanup evidence must be present; actual job outcomes independent of files. M1 legacy schema differs; normalize producers in CI phase, do not silently accept missing required identity fields. Validate lockfile and expected pinned runtime where required. Artifact download failure, malformed/invalid ZIP or missing files must prevent decision success; use pinned GitHub artifact action to transport/extract, not implement ZIP library. In local I-06 simulate transport failure and file set corruption; actual artifact action failure verified at CI boundary.

Representative case families: complete valid fixture; missing file/report; malformed/truncated TAP; missing/extra/duplicate case; skip/todo/failed parent; nonzero/missing/malformed exit; job fail/skip/cancel; wrong identity (commit/run/attempt/job); wrong manifest/lock/runtime; failed collection/transport; bounded diagnostics and synthetic secret marker absent from summary/JSON. Verify CLI exit 0 only for valid pass, nonzero otherwise. Test actual subprocess where exit/file contract matters; inject job outcomes instead of calling GitHub from tests. Review concrete IDs and avoid repeating pure unit matrix unnecessarily.

## Milestone C — one PR workflow, independent jobs and gate

One new `quality-gate.yml`, initially manual validation before enabling pull_request. Candidate job boundaries: static, unit (product + gate unit as separate reports), port, real-db, db-failure, safety (audit included), gate-integration (I-06), quality-gate. Each verification job uses fixed commands, records actual status and scoped artifact with run/attempt identity, runs on isolated hosted runner, no Deploy or secrets, contents: read. Static once as a required job; dependent jobs skipped if prerequisite fails, and gate must reject skipped jobs. Independent jobs may run in parallel; no shared Docker daemon. Retain existing five manual workflows until replacement proven, avoid maintaining two copies of test logic; decide whether to extract a small reusable workflow only after duplication is demonstrated. No broad refactor now.

Final gate depends on all required jobs, uses `if: always()` (subject to whole-run cancellation), checks trusted `needs.<job>.result` for every expected job including U-02/I-06, checks artifact download success, and independently loads expected scope plan from exact checkout. Use SHA-pinned artifact download scoped to current run and names including attempt; do not accept stale rerun artifacts. Require complete rerun of all jobs for a new attempt (fail closed if only some jobs rerun). Use separate directories with exact expected filenames; validate identifiers rather than arbitrary paths. No success on partial artifacts, action failure or missing reports. Gate CLI writes sanitized JSON/summary; job must fail if decision, collection, summary or evidence upload fails. Failure path should still produce bounded diagnostic when possible; total cancellation cannot promise artifact. No continue-on-error bypass. Gate does not certify itself; tests of decision/collector run as independent required jobs, and final gate consumes their real outcomes. Validate integration of job outcomes with actual runner separately.

Enable PR trigger only after manual success and explicit authorization. Use pull_request (not pull_request_target), read-only token, no secrets, fixed runner/actions, exact tested SHA (PR merge SHA vs head SHA clearly record; required-check association verified in GitHub), no paths-ignore or job filters that turn skipped required checks into pass. Do not let workflow use arbitrary input commands. Record execution trust model: PR code can alter tests/workflow/manifest and forge data; review of workflow, manifest and gate code changes required. A general adversarial attestation system is out of scope. Review protected branches/rulesets before changing settings; no automatic merge, no admin bypass assumption.

## Milestone D — actual CI/merge contract acceptance

Use controlled test PR/branch with explicit permission, never mutate shared runtime or use main as negative-test target. Positive full run; controlled missing/failed/skipped job or report; identity mismatch; actual workflow cancellation; verify gate fails or required status absent/non-success and merge blocked for each representative category. Do not introduce arbitrary fault toggles into production gate; use controlled test branch and synthetic fixture changes, restore/remove only authorized branches. Verify required check name unique, associated with current PR revision, no stale green result after new commit, no bypass. GitHub ruleset/branch protection change requires separate explicit permission and readback; if unavailable, document blocker and do not claim enforcement. Avoid real merge to demonstrate block. Required gate check and independent test job conclusions establish observed behavior, not proof against malicious PR. Preserve diagnostic artifact references, actual job status, tested SHA and limitations.

## Exit criteria

- U-02 and I-06 concrete manifests reviewed, all required cases executed and independently verified; G-01/02/03 contract linkage.
- Full Phase 3 product/safety baseline plus gate tests pass at same reviewed SHA; no missing, extra, duplicate, skip or false pass.
- Actual workflow positive and negative representative cases, cancellation and merge-blocking behavior verified after authorized configuration; failure diagnosis and secret-marker absence evidenced.
- Existing manual validation routes kept until successful migration; only remove confirmed redundant execution routes with separate review.
- No deploy, migration, shared DB, cloud credential or UI work. Phase 4 Complete only after evidence acceptance. Phase 5 portfolio presentation separately planned.

Milestone A implemented: [source review and required cases](phase4-a.md). Fixed-runtime typecheck, 18 U-02 cases and independent Artifact verification complete; B now independently verified; C/D not implemented. Existing workflows and branch protection unchanged.

Milestone B Complete: 26 required I-06 cases Verified; [B final evidence](phase4-b.md). Existing Product/Safety archive compatibility and actual CI integration are C work. D not implemented.

## Current status (2026-12-17)

C: review fixes (gate never conditionally skipped; cancellation fails closed; checkout commit asserted), I06-27/28 added (required set 141), historical archive compatibility and local fixed-runtime regression recorded in [C](phase4-c.md); integrated Run 50051188942 on `6d7c2dc` passed 141/141, nine artifacts independently verified — C Complete. D: Merge Contract, PR-trigger branch, proposed ruleset and verification plan in [D](phase4-d.md); nothing applied.

D (2026-12-17): real PR runs verified the positive path, job failure, static failure with skipped dependents, missing artifact and non-reuse of an earlier success. The ruleset, cancellation and the PR-1 merge were not approved, so merge enforcement is not active or verified. See [D](phase4-d.md).

D Complete (2026-12-17): ruleset 29805645 applied with the owner's approval. GitHub refused merges for an out-of-date revision, a pending revision and a failed or cancelled run, and refused an admin direct push and an admin API merge. The PR-trigger merge was allowed only after a full successful attempt. Phase 4 exit criteria met. See [D](phase4-d.md).
