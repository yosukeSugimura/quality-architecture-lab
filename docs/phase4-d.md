# Phase 4 D — Merge Contract

Status: **Complete — Verified** (2026-12-17). Ruleset `29805645` is active on `main` with no bypass. The PR trigger is merged (PR [#1](https://github.com/yosukeSugimura/quality-architecture-lab/pull/1) → `6a9509a`, whose tree equals the verified merge-commit tree `2752713`). On real GitHub, GitHub refused merges for an out-of-date revision, a pending revision, a failed/cancelled run and an admin direct push or API merge, and allowed the merge only after a full successful run. History below keeps the earlier partial state.

## Merge Contract

A change may merge into `main` only if all of the following hold:

| # | Condition | Mechanism | Already verified at lower layers |
| --- | --- | --- | --- |
| MC-1 | The required Quality Gate succeeded | Required status check `quality-gate`, provider pinned to GitHub Actions (app 15368) | — (D) |
| MC-2 | It applies to the latest PR revision | Check runs attach to the head SHA; a new push yields a new pending check. Strict policy: branch must be up to date with `main`, so the tested merge commit matches the merge result | — (D) |
| MC-3 | No required verification job is missing | Gate binds the exact set of eight `needs` results | I06-27 |
| MC-4 | Gate result is not from an old run/revision/attempt | Identity = current `GITHUB_SHA` / run / attempt; artifact names include the attempt | I06-05, I06-28 |
| MC-5 | Fail / skip / cancel is never success | Gate rejects any non-`success` need; the gate job is never conditionally skipped; final `always()` step fails on cancellation | U-02, I06-07, I06-27 |
| MC-6 | Evidence present and intact | Exact file set, manifest bytes, exits, TAP grammar, runtime/cleanup | I06-02…I06-25, I06-28 |
| MC-7 | Gate failure blocks merge | Non-success required check | — (D) |

Trust model: workflow, manifests and gate code come from the PR's own merge commit. A PR can weaken them. Review of `.github/workflows/`, `verification/` and `tests/` changes is required. This is not an attestation system. A PR that deletes the `quality-gate` job leaves the required check pending (blocked). A PR that makes the gate always pass is caught only by review.

## PR workflow design (`qg/enable-pr-trigger`)

- `on: pull_request: branches: [main]` plus the existing `workflow_dispatch`. Not `pull_request_target`. No `paths`/`paths-ignore`: GitHub leaves checks of a path-filtered workflow **pending**, and reports a conditionally **skipped** job as **Success** ([GitHub docs](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks)).
- Only `static` carries a condition (`pull_request` or `refs/heads/main`). Dependent jobs inherit it through `needs`. `quality-gate` is `if: always()` and never skipped.
- `GITHUB_SHA` for `pull_request` is the PR merge commit (`refs/pull/N/merge`). Every job asserts `HEAD == GITHUB_SHA`, and evidence identity uses it. The check is reported on the PR head SHA.
- Fork PRs: read-only `GITHUB_TOKEN`, no secrets. The workflow needs neither write access nor secrets. Artifact transport uses the run-scoped runtime token.
- Concurrency per PR, `cancel-in-progress` for PRs only. A superseded run is cancelled and can never pass.
- Required check name: `quality-gate` (job key; unique across all workflows; legacy dispatch-only workflows never post checks on PR commits).

## Ruleset (applied 2026-12-17, id 29805645)

Current state (read-only, 2026-12-17): `GET /branches/main` → `protected: false`; `GET /rulesets` → `[]`; `GET /rules/branches/main` → `[]`.

```json
{
  "name": "main quality gate",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["~DEFAULT_BRANCH"], "exclude": []}},
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {"type": "pull_request", "parameters": {"required_approving_review_count": 0, "dismiss_stale_reviews_on_push": false, "require_code_owner_review": false, "require_last_push_approval": false, "required_review_thread_resolution": false}},
    {"type": "required_status_checks", "parameters": {"strict_required_status_checks_policy": true, "do_not_enforce_on_create": false, "required_status_checks": [{"context": "quality-gate", "integration_id": 15368}]}}
  ]
}
```

- No bypass actors, so the administrator (owner) is also bound. Direct pushes to `main` stop: every later change, including documentation, goes through a PR with a green `quality-gate`. Approvals are 0 because this is a single-maintainer repository. The PR rule exists to route changes through the check, not to stand for independent review.
- Apply: `gh api -X POST repos/yosukeSugimura/quality-architecture-lab/rulesets --input ruleset.json`. Read back with `GET /rulesets/{id}` and `GET /rules/branches/main`.
- Recovery: `gh api -X PUT repos/yosukeSugimura/quality-architecture-lab/rulesets/{id} -f enforcement=disabled`, or `-X DELETE`. This restores the current unprotected state.

## Verification plan (real GitHub, minimal PRs)

Detailed decision matrices are already covered by U-02/I-06. Only failure classes that need a real GitHub run are exercised here. Each observation records PR, head SHA, run/job IDs, `quality-gate` conclusion and `gh pr view --json mergeStateStatus,statusCheckRollup`. No negative PR is merged, and `main` never receives a failing change.

| Step | PR / commit | Scenarios | Expected |
| --- | --- | --- | --- |
| 1 | PR-1 `qg/enable-pr-trigger` (before ruleset) | trigger works on PR | 9 jobs, `quality-gate` success |
| 2 | apply ruleset, read back | configuration evidence | rules active on `main` |
| 3 | PR-1 | all required verification passes | `mergeStateStatus=CLEAN` |
| 4 | PR-1 + empty commit, observe while running | latest revision unverified; only an older green run exists | `BLOCKED` until new run succeeds, then `CLEAN` |
| 5 | PR-2 `qg/merge-probe` c1: failing product, safety and gate assertions | Product / Safety / Gate Test failure | 3× `JOB_NOT_SUCCESS`, `BLOCKED` |
| 6 | PR-2 c2: type error | Static failure → dependent jobs skipped | `JOB_NOT_SUCCESS` (skipped), `BLOCKED` |
| 7 | PR-2 c3: one evidence upload removed | Artifact missing | `TRANSPORT_FAILED`, `BLOCKED` |
| 8 | PR-2 c4: clean change, run cancelled | Run cancellation | `quality-gate` not success, `BLOCKED` |
| 9 | merge PR-1 (approval) | PR trigger active on `main` | merge succeeds only when `CLEAN` |
| 10 | close PR-2, delete probe branch | cleanup | — |

## Approvals (granted by the owner, 2026-12-17)

1. `gh` credentials with admin rights for `yosukeSugimura/quality-architecture-lab`. The current API account has read only (dispatch returned HTTP 403).
2. Open PR-1 and PR-2.
3. Create the ruleset above.
4. Merge PR-1.

Until these are done, Milestone D is **not verified** and merge enforcement is **not active**.

## Observed results on real GitHub (2026-12-17)

Every row is a separate `pull_request` run, attempt 1, with no rerun and no cancellation. Identity commit = PR merge commit (`GITHUB_SHA`); head = PR head SHA (where the check is reported). Gate output is taken from the downloaded `gate-decision` artifact.

| Scenario | PR / head | Run | Identity (merge) | Jobs | `quality-gate` | Gate reasons | PR state after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| All required verification passes | #1 `7d9b38d` | [50056244009](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50056244009) | `0931994` | 8/8 success | **success** (job 154315664018) | none; 141/141, nine artifacts independently verified | `CLEAN` |
| Baseline for staleness | #2 c0 `7d9b38d` | [50056650559](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50056650559) | `df9e26b` | 8/8 success | success | none | `CLEAN` |
| Product + Safety + Gate test failure; newer revision after an older success | #2 c1 `6d2b63c` | [50056986746](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50056986746) | `cddbacd` | product-unit, safety, gate-unit failure; others success | **failure** | `JOB_NOT_SUCCESS` product-unit, safety, gate-unit | `UNSTABLE` |
| Static failure → required jobs skipped | #2 c2 `6b86297` | [50057290228](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50057290228) | `738b396` | static failure; seven skipped | **failure** | `JOB_NOT_SUCCESS` ×8 | `UNSTABLE` |
| Artifact missing although every job succeeded | #2 c3 `012ba7d` | [50057512932](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50057512932) | `34a0e55` | 8/8 success (http-port upload removed) | **failure** | `TRANSPORT_FAILED` ×8 | `UNSTABLE` |

- **Stale success not reused:** while c1 was running, the rollup for the new head `6d2b63c` had no `quality-gate` result. c0's earlier success stayed attached to `7d9b38d` only. In every failing run, `Evaluate required evidence` and `Enforce gate outcome` failed.
- **Finding — checks are per head SHA, not per PR:** PR-2 opened at the same head as PR-1 immediately showed PR-1's successful `quality-gate`. A different base would make that result stale. The proposed strict ("up to date") policy, which requires the branch to contain the current `main`, addresses this. Recorded, not yet enforced.
- PR-2 ([#2](https://github.com/yosukeSugimura/quality-architecture-lab/pull/2)) was closed without merge. The probe branch `qg/merge-probe` was deleted. `main` never received a failing change.
- Structured record: [evidence/phase4-d-pr-runs.json](evidence/phase4-d-pr-runs.json).

## History — state before the ruleset

Until the owner approved the ruleset, cancellation and the PR-1 merge, the probe PR showed `UNSTABLE`/`MERGEABLE` after gate failures. GitHub displayed the failure but did not block. That state is why the gate alone is not Merge Enforcement.

## Merge enforcement observed (ruleset 29805645)

Readback before: `rulesets=[]`, `rules/branches/main=[]`, `protected=false`. After: ruleset `main quality gate`, `enforcement=active`, `bypass_actors=[]`, `current_user_can_bypass=never`. Effective rules on `main`: deletion, non_fast_forward, pull_request (0 approvals; GitHub defaults added `allowed_merge_methods` and `require_extra_approval_for_unattributed_changes: true`), and required_status_checks `quality-gate` / integration 15368, strict. Every action below used the **owner (admin) account**.

| Scenario | Observation | Result |
| --- | --- | --- |
| Direct push to `main` | `git push` of a docs commit → `GH013: Changes must be made through a pull request. Required status check "quality-gate" is expected.` | **Rejected**; `main` unchanged |
| Only an old success exists (PR behind `main`) | PR-1 head `7d9b38d` had `quality-gate` success, but `main` had moved → `mergeStateStatus=BEHIND`; merge API → 405 `Required status check "quality-gate" is expected` | **Refused** (admin, server-side) |
| Latest revision not yet verified | after updating PR-1 to `92432da`, run [50059315499](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50059315499) in progress → `BLOCKED`; merge API → 405 `… is expected` | **Refused** |
| Run cancellation | run cancelled after static: seven jobs `cancelled`; `quality-gate` (job 154326013153) still ran and concluded **failure** (`TRANSPORT_FAILED` static, `JOB_NOT_SUCCESS` ×7); `BLOCKED`; merge API → 405 `Required status check "quality-gate" is failing` | **Refused** |
| Full re-run (attempt 2) | all nine jobs success (gate job 154327105816); gate consumed only attempt-2 evidence; nine artifacts independently verified, 141/141, identity = run `GITHUB_SHA` `177600b` | `CLEAN` |
| Merge | API merge pinned to head `92432da` → merged as `6a9509a` | **Allowed** |

- Merge correctness: `6a9509a` has parents `2d3ae66` (main) and `92432da` (head), and tree `2752713`. This is identical to the tree of the verified merge commit `177600b`. GitHub later regenerated `refs/pull/1/merge` as `adeb85e` with the same parents and tree; the run identity correctly stays at the run's own `GITHUB_SHA`.
- Product/Safety/Gate test failure and static-failure skip end in `quality-gate` failure (PR #2 rows above). A failing `quality-gate` is refused at merge (the cancellation row). Both links of the chain were therefore observed on GitHub without another failing PR.
- Branches `qg/enable-pr-trigger` and `qg/merge-probe` were deleted after use. PR #2 is closed and unmerged.
- Recovery: `gh api -X PUT repos/yosukeSugimura/quality-architecture-lab/rulesets/29805645 -f enforcement=disabled` (or `-X DELETE`).
- Operation from now on: every change, including docs, goes through a PR with a green `quality-gate` on an up-to-date branch. This closure was merged that way.

## Remaining limits

- A PR can change the workflow, manifests or gate itself. Review is the control; with 0 required approvals in a single-maintainer repository, that review is the author's own.
- `require_extra_approval_for_unattributed_changes` is a GitHub default this project did not need. It did not affect these merges.
- Artifact contents prove execution on GitHub-hosted runners for the stated commit. They are not an attestation against a malicious workflow change.
