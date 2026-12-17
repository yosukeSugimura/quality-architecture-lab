# Final Quality Audit (2026-12-17)

An independent review of the whole repository after Phase 4 C/D, including the changes made in this round. Scope: traceability, test strategy, architecture, security/safety and developer experience. Findings are classified below. "Fixed" means changed and verified by CI evidence.

## Traceability (Risk → … → Merge Contract)

Checked mechanically against the reviewed files:

- R-01…R-08 → C-01…C-08 / G-01…G-03 → Guarantee IDs per [Guarantee mapping](guarantee-mapping.md). R-09 → C-09 → E-01 is Conditional: no UI exists under `src/`, so the trigger condition (a UI with its own screen contract) is not met and no E2E is added.
- All 141 required manifest entries map to exactly one Quality Gate job. Every manifest `testName` occurs literally in its source file. Every Guarantee ID except E-01 has required cases: S-01 1, U-01 24, I-01 9, I-02 7, I-03 9, I-04 31, I-05 6, U-02 18, I-06 28. The 11 safety cases belong to ADR 0003, not to a product Guarantee.
- Execution → Evidence → Gate: verified on one commit and one run ([C](phase4-c.md)), and on real PRs ([D](phase4-d.md)).
- Gate → Merge Contract: connected. Ruleset 29805645 requires `quality-gate` (GitHub Actions) on an up-to-date branch with no bypass, and refusals were observed on GitHub ([D](phase4-d.md)).

## Findings

| Severity | Finding | Status |
| --- | --- | --- |
| Blocker | Merge enforcement was not active: no ruleset on `main`, and the PR trigger was unmerged. | Resolved with owner approval: ruleset 29805645, PR #1 merged; MC-1/MC-2/MC-7 observed ([D](phase4-d.md)) |
| Should fix | Gate job could be conditionally skipped (`github.ref` condition), and GitHub treats a skipped job as a successful required check. | Fixed (`bd636a0`); verified in C and D runs |
| Should fix | A cancelled run could end with every gate step skipped and the job reporting success. | Fixed (`Enforce gate outcome`). An actual cancellation on GitHub produced a failed `quality-gate` and a refused merge |
| Should fix | CI adapter's needs-binding and scope-set checks were untested TypeScript. | Fixed: I06-27/28 with mutation check; 141 required |
| Should fix | Checked-out tree was not asserted against `GITHUB_SHA`. | Fixed in all nine jobs |
| Should fix | Status lines in README / roadmap / mapping did not reflect the C/D state. | Fixed; historical records kept |
| Nit | `collector.ts`, `cli.ts` and `ci.ts` use dense single-line style, which makes them harder to review than their size suggests. | Not changed. Behaviour is covered by 46 gate tests; reformatting now would only churn verified code |
| Nit | Pinned Node `v22.24.0` appears in `.node-version`, `package.json` engines and `collector.ts`. | Not changed; any drift fails closed |
| Future | Seven legacy manual workflows (M0–M2c, Phase 4 A/B) duplicate the integrated gate. The plan keeps them until the replacement is proven and a separate review approves their removal. | Not changed |
| Future | Required checks are per head SHA. The same head in another PR shows the earlier result (observed in D). | Mitigated by the strict policy now enforced (a behind PR was refused) |
| Future | Trust model: a PR can modify the workflow, manifests and gate. Review is the control; there is no attestation. A CODEOWNERS file plus required review is only meaningful with a second maintainer. | Out of scope |

## Test strategy

Testing Trophy order is respected. Static (1) and Unit (24 + 18) carry the branching logic. HTTP/port integration (15) checks boundary wiring and failure injection. Real-DB integration (44) covers what mocks cannot: tenant predicates, side effects and transactions. Tooling integration (28) covers report/CI-adapter behaviour. No E2E, by design. No duplicate product assertions remain after M3. The two new cases cover a new failure class only, not a repetition of the U-02 decision matrix.

## Architecture

Domain policy is pure. The use case owns decision order. Adapters own HTTP and SQL. The DB boundary verifies identity per physical client before writes. Gate responsibilities stay separated: G-01 pure decision, G-02 collection, G-03 projection, and the CI adapter owns trusted context. No over-engineering beyond the stated scope was found.

## Security / safety

- Actions pinned to official tag SHAs (verified via API). `contents: read`, `persist-credentials: false`, no secrets, `pull_request` only (not `_target`), no `continue-on-error`.
- `npm audit` 0 vulnerabilities (local and CI). Lockfile byte-checked in the safety scope.
- Real artifacts from C and D were scanned for credentials, tokens, connection strings and 48-hex DB passwords: none found.
- Gate output contains fixed codes, job keys and known IDs only (I06-22).
- Resource cleanup: CI inventory and cleanup diagnostics are present for every DB scope. DB suites were not run on the shared local daemon. Temporary test directories are removed in `t.after`.

## Developer experience

The README explains purpose, structure, diagrams, status, reproduction commands, safety conditions and where the evidence lives. [Local run](local-run.md) maps each scope to its command and workflow. After the ruleset, all changes go through PRs; [D](phase4-d.md) records the recovery command.
