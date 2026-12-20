# Guarantee mapping

Status: Phase 3 Complete — S-01/U-01/I-01–I-05 verified together at e2e4cdd459bd5738b5b19a8bd964fe8639257bbe ([M3 final evidence](phase3-m3.md)). U-02 Verified at a96cee4; I-06 Verified at f6ec7cc; E-01 Conditional. Guarantee IDは設計上の保証単位であり、Case数やJob IDではない。

| Guarantee ID | Risk | Contract | Primary layer / boundary | Evidence |
| --- | --- | --- | --- | --- |
| S-01 | R-02 | C-03,C-04,C-05 | Static: role/actionの型と、実装で網羅性を表現した箇所をtypecheck。実行時の保証ではない | typecheck exit |
| U-01 | R-02 | C-03,C-04,C-05 | Unit: viewer/editor × read/update、未知roleおよび未知actionのdefault deny | unit report |
| I-01 | R-01,R-02,R-04,R-06 | C-01,C-04,C-08 | HTTP Integration: 認証ポートのunauthenticated→401、unavailable→500、DB呼び出しなし。認証済みviewer等の主体・roleを任意body/query/headerで上書きできないこと（拒否または無視）。viewerの偽装更新は成功せず書き込みなし | status/body, repository呼び出し観測 |
| I-02 | R-03,R-04,R-06 | C-02,C-03,C-05,C-07 | HTTP + real DB: 同一resourceIdかつ異なるnameのA/B fixtureでviewer/editorのGETの対象値を確認。所属なし・対象不在（他組織にのみ存在）のGET/PATCHが同一404 body、全対象行不変 | status/body, DB before/after |
| I-03 | R-02,R-03,R-04 | C-03,C-04,C-05,C-07 | HTTP + real DB: viewer/editorの許可参照、editor更新は対象1行のみ変更、同一IDの別組織行は不変。viewer拒否は全対象行不変。未知roleがDB制約により永続化不能なら制約を確認し、portから未知roleが渡るケースはHTTP境界で403・更新なしを検証する。応答のid/nameと永続化を確認 | status/body, 独立SQLによる全fixture行のbefore/after |
| I-04 | R-04 | C-06,C-07 | HTTP + real DB: ID形式・bodyの型/欠落/未知field/正規化後長さ/NUL・孤立サロゲート・JSON構文・Content-Type・重複キーの最終値を代表値と境界値で検証。400 codeと全対象行不変、許可された正常値の正規化はI-03 | status/body, DB readback |
| I-05 | R-03,R-05,R-06 | C-02,C-08 | Integration: 実DBで制御されたcommit前失敗とrollback、500固定code、内部情報非開示。commit結果不明はportで確定失敗と区別した結果を注入し、500 UPDATE_OUTCOME_UNKNOWN・成功応答なし・自動再試行なしを検証（実DBでの結果不明再現・結果確定は対象外）。更新0件→404も確認 | status/body, DB state, 呼び出し回数 |
| U-02 | R-07 | G-01 | Unit: gate判定の欠落・重複・想定外・失敗・不正・skip | unit report |
| I-06 | R-07,R-08 | G-01,G-02,G-03 | Tooling integration: synthetic report、必須Test Case ID欠落、runner/job失敗、skip、artifact欠落・破損、run/commit/attempt不一致を用いた収集・判定・診断、合成の秘密値がsummary/artifactに含まれないこと（実際のworkflow cancel/required checkはPhase 4で確認） | process exit, summary |
| U-03 | R-10 | G-04 | Unit: Gate判定の写し方（PASS / FAIL / 判定未生成）、Evidence状態、診断観測を保証確認に数えないこと、Guarantee状態、件数の重複防止、Failure分類、Markdown / HTMLのEscape、履歴比較の条件 | unit report |
| I-07 | R-10 | G-04 | Tooling integration: 実際のGate（ci.ts / cli.ts）の出力と合成Evidenceから、Report CLIがJSON・Markdown・HTMLを整合して生成すること。Job失敗、Static失敗と後続skip、Artifact欠落、旧Attempt、判定未生成、書き込み失敗。Gateの入出力を変更しないこと | process exit, report files |
| E-01 | R-09 | C-09 | Browser E2E: UI導入かつ独自の画面契約がある場合のみ | trace on failure |

## Risk × Contract coverage

RiskとContractの組ごとに、対応するGuarantee IDを以下に明記する。行に複数IDがあっても直積すべてを保証する意味ではない。主表は保証の内容、この表はRisk表に定義された組の照合用であり、変更時は両者を確認する。

| Risk | Contract → Guarantee ID |
| --- | --- |
| R-01 | C-01→I-01; C-08→I-01 |
| R-02 | C-03→U-01/I-03; C-04→U-01/I-01/I-03; C-05→U-01/I-03 |
| R-03 | C-02→I-02/I-05; C-03→I-02/I-03; C-05→I-02/I-03; C-07→I-02/I-03 |
| R-04 | C-04→I-01/I-03; C-06→I-04; C-07→I-02/I-03/I-04 |
| R-05 | C-02→I-05; C-08→I-05 |
| R-06 | C-01→I-01; C-02→I-02/I-05; C-08→I-01/I-05 |
| R-07 | G-01→U-02/I-06; G-02→I-06 |
| R-08 | G-03→I-06 |
| R-09 | C-09→E-01 (Conditional) |
| R-10 | G-04→U-03/I-07 |

## Why these layers

Unitで全role/action分岐を担保し、Integrationでは代表的な許可・拒否がHTTPと実DBまで正しく接続されることを確認する。同じ分岐を全件ブラウザで再検証しない。DBの条件漏れはMockだけでは検出できない。DB失敗は制御されたテスト用の失敗条件で再現する。commit結果不明の応答契約はport境界で検証し、実DBでの結果確定や並行競合の保証とは区別する。DB readbackは検証対象Repositoryと独立したSQLで行い、同じtenantId条件漏れを期待値側に持ち込まない。

E-01は現時点でConditional（UI未採用）。それ以外はPhase 2〜4の予定。各Guarantee IDに実際のTest Case IDとテスト位置、結果、CI run URLを後続Phaseで追記し、実装済みと検証済みを区別する。未実行・skip・失敗の必須Test Caseを含む保証単位は保証済みと扱わない。実行単位との関係は[Test strategy](test-strategy.md)を参照。

## Phase 2 evidence / Phase 3 handoff

[Run #3](phase2-evidence.md) はS-01の現行型検査とI-01〜I-05の一部の代表ケースに関連する先行Evidence。正式なCase ID・必須集合との照合前のため、Guarantee statusはPlannedのまま。当時U-01の完全な分岐表は未実装だった。M1で実装・必須Case照合・Artifact確認を完了。U-02/I-06のgate検証は未実装。既存検証を再利用・移管する方針は[Phase 3 plan](phase3-plan.md)を参照。

## M1 implementation linkage

| Guarantee | Required ID | Source | Status |
| --- | --- | --- | --- |
| S-01 | STATIC-TYPECHECK | tsconfig.json, tests/static/authorization.types.ts | Verified — [M1 Run #1](phase3-m1.md) |
| U-01 | U01-01–04; U01-05/06 individual suffix IDs | tests/unit/authorization.test.ts | Verified — [M1 Run #1](phase3-m1.md) |

The exact required set (1 static check and 24 unit cases) is in [required-cases.json](../verification/required-cases.json). M1/M2a entries remain unchanged; M2b entries appended. Filter by layer and reviewed scope for each run. Do not use as a complete Phase 3 or PR gate expectation. See [M1 review](phase3-m1.md).

M1 final review: [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49785365301), commit `72b9922fd6d9b32873af190bb285b1415b987ebf`, static 1 / unit 24 successful. Downloaded artifact identity, manifest blob, exact TAP names and exit codes independently checked. This is historical evidence for the tested commit, not a guarantee for future changes. I-01–I-05 were planned at M1 closure; see [M2 plan](phase3-m2.md).

## M2a implementation linkage

| Guarantee | Required IDs | Source | Status |
| --- | --- | --- | --- |
| I-01 | I01-01-*; I01-02-*; I01-03–05 | tests/integration/http-auth.test.ts | Verified — [M2a Run #1](phase3-m2a.md) |
| I-03 | I03-04-read/update | tests/integration/http-auth.test.ts | Port cases verified — M2a Run #1; combined status below |
| I-05 | I05-02; I05-03-http; I05-04-* | tests/integration/failure.test.ts | Partially verified — M2a Run #1; actual rollback and rowCount=0 remain |

15 required HTTP/Port cases all verified with downloaded artifact and exact manifest comparison (M2a Run #1). M1 historical evidence remains tied to 72b9922. See [M2a review](phase3-m2a.md).

M2a final evidence: [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49805063681), tested commit `b9a2f25697035fa006f687acc304ef4494bd632c`. Static check and 15 port cases passed; ZIP digest, exact names and both exits verified. See [M2a acceptance](phase3-m2a.md). I-01 Verified; I-03/I-05 remain partial. I-02/I-04 planned.

## M2b implementation linkage

| Guarantee | Required IDs | Source | Status |
| --- | --- | --- | --- |
| I-02 | I02-01-*; I02-02-*; I02-03–06 | tests/integration/resources.test.ts | Verified — [M2b Run #1](phase3-m2b.md) |
| I-03 | I02 permitted GET evidence; I03-01; I03-02-*; I03-03; M2a I03-04-* | tests/integration/resources.test.ts + M2a | Verified — M2a + [M2b Run #1](phase3-m2b.md) |
| I-04 | I04-01-* through I04-08-* | tests/integration/resources.test.ts | Verified — [M2b Run #1](phase3-m2b.md) |

42 required real DB child cases, parent suite is an infrastructure container, not a Case ID. M2c I-05 transaction/zero-row verified; see final evidence below. See [M2b review](phase3-m2b.md).

M2b final evidence: [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49807179989), tested commit `afc7aec7a051d3975d2b881d149aacb97e26c3ae`; 42 exact required child cases plus parent passed, artifact digest, static/runtime/cleanup and both exits verified. I-02/I-03/I-04 Verified; I-05 partial. See [M2b acceptance](phase3-m2b.md).

## M2c implementation linkage

| Guarantee | Required IDs | Source | Status |
| --- | --- | --- | --- |
| I-05 | I05-01; I05-03-db | tests/integration/database-failure.test.ts | Verified — M2a + [M2c Run #1](phase3-m2c.md) |

Two required child cases with layer integration-real-db-failure. Separate parent suite M2c owned transaction failure suite; not a Case ID. See [M2c review](phase3-m2c.md). Existing M1/M2a/M2b cases remain unchanged. M3 reviews full current commit evidence and migration before Phase 3 closure.

M2c final evidence: [Run #1](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/49809506590), tested commit `031aa2a4755d85f78f73fff71ba83f959823c0e2`; two exact required children and parent passed, archive digest, static/runtime/cleanup and both exits verified. I-05 Verified with M2a + M2c. All seven Phase 3 Guarantee IDs have historical milestone evidence; same-commit M3 review remains pending. See [M2c acceptance](phase3-m2c.md).

M3 migration review: historical product evidence preserved; duplicate Phase 2 product assertions removed from active safety path. The 83 product Case entries and STATIC-TYPECHECK remain unchanged. Eleven safety checks have a separate expected manifest; no new product Guarantee ID. [M3 migration and full verification](phase3-m3.md) defines same-commit acceptance, still pending.

## M3 same-commit acceptance (current authoritative status)

All seven Phase 3 guarantees Verified on `e2e4cdd459bd5738b5b19a8bd964fe8639257bbe`. [M3 final evidence](phase3-m3.md) supersedes historical partial statuses above. Product manifest: 83 cases + STATIC-TYPECHECK; safety manifest: 11 independent checks. Phase 4 U-02→G-01; I-06→G-01/G-02/G-03 verified in B scope. [Phase 4 implementation plan](phase4-plan.md).

## Phase 4 A implementation linkage

U-02 → G-01: 18 required gate-unit cases in [required-gate-cases.json](../verification/required-gate-cases.json), [gate.test.ts](../tests/unit/gate.test.ts), [decision.ts](../verification/gate/decision.ts). Verified — [A final evidence](phase4-a.md). I-06 and G-02/G-03 verified within B tooling scope; CI integration remains C. Existing Product and Safety manifests unchanged. See [A review](phase4-a.md).

Milestone B Complete: 26 required I-06 cases Verified; [B final evidence](phase4-b.md). Existing Product/Safety archive compatibility and actual CI integration are C work. D not implemented.

## Current status (2026-12-17)

Required set is now 141 (I-06 26 → 28: I06-27/28 cover the C adapter's needs binding and scope-set acceptance). Every required manifest entry maps to exactly one Quality Gate job; every Guarantee ID except E-01 (Conditional, no UI) has required cases. U-02/I-06 statuses above remain tied to their A/B tested commits. All 141 items verified together on `6d7c2dc5af0bb42563c688dcdf14aa947b8cb9c9`, Run [50051188942](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50051188942) ([Phase 4 C](phase4-c.md)). This supersedes the per-milestone tested commits as the current same-commit baseline. Merge enforcement is prepared, not applied ([Phase 4 D](phase4-d.md)). Real PR runs confirm that the gate fails on job failure, skipped required jobs and missing artifacts ([D](phase4-d.md)). Merge enforcement is not active. Since 2026-12-17 the gate result is enforced at merge by ruleset 29805645 ([D](phase4-d.md)).

## Phase 5 (2026-12-20)

R-10 → G-04 → U-03 / I-07 added for the reporting engine ([Reporting contract](reporting-contract.md)). 16 report-unit and 10 report-integration required cases in [required-report-cases.json](../verification/required-report-cases.json); the plan has 10 scopes and 167 required items (Phase 4's 141 unchanged). E-01 stays Conditional: the Quality Dashboard is a reporting UI, not the product UI that C-09 covers. The reporting engine reads this file's main table and the Risk × Contract table, so the column layout of both tables is part of the reporting contract (I07-09). Verification evidence: [Phase 5](phase5.md).

Phase 5.1 (2026-12-20): U-03 16 → 18 (U03-17 step summary order and progressive disclosure, U03-18 size budget and omission notice), I-07 10 → 11 (I07-11 report artifact link only for a saved artifact of the same run); I07-09 also checks that no link is made to a document missing at the tested commit. Required items 167 → 170; the earlier 167 are unchanged. See [Phase 5.1](phase5.md#phase-51--github-actions-native-reporting).

Phase 5.2 (2026-12-21): the reporting engine gains an AI Interface (`ai-context.json`) and a results-first Human Interface, both projections of the same report. No new Risk or Guarantee: R-10 / G-04 already cover misrepresenting the quality state, and the new failure classes (static vs test-case mix-up, observed vs verified, AI / human inconsistency, AI-output leakage, snapshot compatibility) are verified under U-03 (18 → 19, U03-19) and I-07 (11 → 12, I07-12), with several existing cases extended. Required items 170 → 172; the earlier 170 are unchanged. See [Phase 5.2](phase5.md#phase-52--human--ai-centered-quality-reporting).

