# Phase 3 — Contract-driven verification plan

Status: M0/M1 Complete / M2a Complete / M2b Complete / M2c Complete / M3 migration implemented / same-commit verification pending (2026-12-16)

## Goal / baseline

Phase 2 [Run #3](phase2-evidence.md)で成立した最小API・固定Runtime・隔離DB経路を利用し、[Product Contract](product-contract.md) C-01〜C-08を[Guarantee mapping](guarantee-mapping.md)の責務境界で検証可能にする。Phase 2の3テストは代表確認であり、全Guaranteeの成立を意味しない。Case数やcoverage率を目的にしない。

## Scope and order

| Milestone | Output | Exit |
| --- | --- | --- |
| M0 Safety / existing coverage | ADR 0003と現行DB・HTTP・起動/終了のレビュー、最小の安全性修正、既存3テストのassertion棚卸し | 未検証接続で書かないこと、所有確認、失敗時の停止・cleanupの検証方法を確立 |
| M1 Static / Unit | S-01 / U-01、必須check/Case IDのレビュー済み集合 | 独立実行でき、policy分岐・default denyを保証 |
| M2 HTTP / real DB | I-01〜I-05、独立SQL readback、制御された失敗 | 下記Case集合に基づき成功・拒否・副作用・異常系を確認 |
| M3 Execution / evidence | 独立実行経路、Case IDとreport/commit/runの対応、mapping更新 | 全必須Caseを実行して成功、未実行/skip/欠落なし、制約と未保証を記録 |

U-02 / I-06、G-01〜G-03のgate実装・PR required check・取消時のmerge制御はPhase 4へ。E-01/C-09はConditionalのまま、独立UI契約がないため今回UI/E2Eを追加しない。Release Smokeは未定義。

## M0: Safety prerequisite

M0着手前のlab-db.tsではPool全体に対する初回identity照合後、別のpool.query/connectで処理していた。M0で各checkoutの照合に変更し、Run #5で代表経路を検証済み。ADR 0003のwrite前条件に照らし、取得した物理clientごとにread-only照合を行うか、検証済み専用clientに処理を限定する最小方式を比較・実装する。PGOPTIONS等のambient設定混入を拒否または除外し、任意URL/remote Dockerを新たに許可しない。PGの認証情報をログへ出さない。

検証はテスト所有の隔離コンテナまたは副作用なしの注入境界だけを使用し、実際の共有DB・外部ホストに接続しない。接続条件/identity不一致時にfixtureや更新へ到達しないこと、再接続・起動途中の制御された失敗・abort・所有不一致時のcleanup拒否を確認する。削除対象は所有確認済みIDのみ。コンテナ/volumeの残存を独立確認する。対話デモ入口のlisten/abort競合をレビューし、必要な修正に限定する。強制kill/daemon故障による回収不能は未保証として残す。上記はProduct Contractを変更せず、運用安全性の先行条件として扱う。

## M1–M2: Guarantee / Case plan

以下は実装前の必須Case ID案。各IDは独立した実行結果を持ち、表の複数データは必要に応じて個別の安定suffixへ分割し、レビュー済みmanifestに列挙してから実行する。曖昧なテスト名・実行後の結果から期待集合を生成しない。StaticはCaseと区別したcheck ID。

| Guarantee | Planned check / Case ID | Required assertions / data |
| --- | --- | --- |
| S-01 | STATIC-TYPECHECK | strict typecheck; Actionと型境界。実行時roleの保証ではない |
| U-01 | U01-01〜04 | viewer/read allow, viewer/update deny, editor/read allow, editor/update allow |
| U-01 | U01-05〜06 | unknown role / unknown action default deny（null/undefined/未知文字列など代表値） |
| I-01 | I01-01 | unauthenticated 401、主体偽装付きでもrepository呼び出し0 |
| I-01 | I01-02 | unavailable / auth throw 500、固定body、repository呼び出し0 |
| I-01 | I01-03〜05 | authenticated viewerへのheader/query/bodyによるuserId/role上書き不可、拒否または無視、update呼び出し0 |
| I-02 | I02-01〜02 | tenant A/B同一ID・異名GET（viewer/editor）、正しい主体と対象のみ返却 |
| I-02 | I02-03〜06 | 所属なしと他組織にのみ存在するIDのGET/PATCH、同一404 body、全fixture行不変 |
| I-03 | I03-01 | editor PATCHでtrim済みname、id/nameのみ、指定行のみ変更、別組織同一ID不変 |
| I-03 | I03-02 | viewer PATCH 403、全fixture行不変 |
| I-03 | I03-03〜04 | 未知roleのDB制約拒否、port注入で403・update呼び出し0 |
| I-04 | I04-01〜02 | tenantId/resourceIdの形式（空、長さ65、非ASCII、encoded slash、改行、不正escapeなど）、有効境界1/64・大小文字区別 |
| I-04 | I04-03〜05 | JSON object/name型・欠落・余分なfield・null/array、trim後空/101、Unicode codepoint長1/100、NUL/孤立サロゲート |
| I-04 | I04-06〜08 | malformed JSON / 非JSON Content-Typeは認証より前に400・DB accessなし、重複キーは最終値（有効/無効） |
| I-05 | I05-01 | 実DB制御失敗で500固定code、rollback・全行不変、内部情報なし |
| I-05 | I05-02 | portからunknownを注入、500 UPDATE_OUTCOME_UNKNOWN、成功応答なし、update呼び出し1・自動再試行なし |
| I-05 | I05-03 | 更新0行→404、Repositoryの結果区別とHTTP mappingを適切な境界で検証。実DBの0行経路も確認 |
| I-05 | I05-04 | repositoryの読み取り失敗で500固定code、内部情報なし |

正本MappingのI-03にある許可GETはI02-01/02と同じ実行Evidenceへ対応させ、重複テストを作らない。I-04の有効入力境界は成功・正規化を検証し、不正入力は400・全行不変。構文エラー前段のDB accessなしはI-01と同じ観測helperを利用し、実DB状態確認と呼び出し観測を混同しない。I-05の0行は共有環境で並行削除せず、所有DBで制御された条件とport境界を分けて確認する。未知commit結果の実DB再現・結果確定は対象外。

## Reuse and placement

- Node標準node:test / node:assertを採用候補とする（Phase 2で利用済み）。Vitest、Playwright、ORM、DI frameworkを追加しない。必要性が発生した場合だけADRを再評価。
- 提案配置: tests/unit/authorization.test.ts、tests/integration/http-auth.test.ts、tests/integration/resources.test.ts、tests/integration/failure.test.ts、tests/support/。安全性基盤のテストはProduct Guaranteeと別ID/別実行単位。
- Phase 2のvalidator/cleanupは基盤確認として残す。HTTP/DB代表assertionは対応するCaseへ移管し、同じ保証を二重保守しない。既存の手動Workflowは置換する検証経路の成功を確認するまで維持し、歴史的Evidenceを失わない。
- UnitはDocker不要。HTTP port注入はloopbackのみ。実DB suiteは所有されたDBを利用し、ケース独立性を優先。共有suite内のfixture再初期化は所有確認済み接続だけで実施し、並列のデータ干渉や実行順依存を避ける。全行readbackはrepositoryの検索条件を再利用しない。
- Static対象はsrcだけでなく新規TSテスト・helperも含める。必要なら専用tsconfig。失敗理由をCase IDとassertionで特定できるようにする。

## M3: Evidence and acceptance

レビュー対象のmanifest（例: verification/required-cases.json）にcheck ID、Case ID、Guarantee ID、source、layer、必須/条件付きを記録。実行reportとは独立に管理する。同一Caseが複数Guaranteeを支えてよい。node:testのreportからCase ID・pass/fail/skipを取得し、実行対象commit/run/attemptとともに残す。期待集合との照合はPhase 3完了レビューで行い、機械的なPR合否判定・collector契約はPhase 4。

ローカル選択実行と全件確認を区別する。既存のGitHub-hosted runnerによる手動検証経路を最小限拡張する案とし、contents: read、SHA固定Actions、npm ci、固定DB digest、Deployなし、secretsなしを維持する。Workflowの実行・変更は別途明示指示の範囲内。実行前に呼び出し先・権限・副作用をレビューする。

### Exit criteria

- M0の安全性前提を実装・検証し、残る不可避な限界を記録。
- S-01/U-01/I-01〜I-05の必須Case集合をレビューし、全件実行成功。欠落・skip・失敗を成功扱いしない。
- Mappingの各GuaranteeにCase ID、コード位置、run/commit、結果を記録し、実装済みと検証済みを区別。
- Phase 2の既存assertionとの重複・不要なE2E・過剰な基盤をレビューし、独立SQL・cleanup・failure pathを確認。
- G-01〜G-03/U-02/I-06はPhase 4へ引き渡す。UI/E-01はConditionalのまま。
- 実行結果確認後にのみPhase 3 Completeへ更新。

M0はオーナー承認のもと完了。[M0 Evidence](phase3-m0.md)を参照。M1はArtifact内の必須集合・終了コード・実行結果を照合して完了。[M1 Evidence](phase3-m1.md)を参照。M2の具体的な実装計画は[Phase 3 M2](phase3-m2.md)。M2aは必須Case・Artifact照合を完了。[M2a Evidence](phase3-m2a.md)参照。M2bは必須Case・親Suite・Runtime・CleanupのArtifact照合を完了。[M2b Evidence](phase3-m2b.md)参照。M2cは必須Case・親Suite・Runtime・CleanupのArtifact照合を完了。[M2c Evidence](phase3-m2c.md)参照。M3の重複整理と実行経路のレビューは実装済み。[M3手順](phase3-m3.md)に従う同一commit全体検証は未実施。Quality Gateは未着手。
