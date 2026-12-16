# Guarantee mapping

Status: Planned — 現時点の既存保証はなし。全行未実装。以下のIDは保証単位（Guarantee ID）の計画であり、テスト件数やCI Job IDではない。1保証単位に複数のテストが対応してよい。

| Guarantee ID | Risk | Contract | Primary layer / boundary | Evidence |
| --- | --- | --- | --- | --- |
| S-01 | R-02 | C-03,C-04,C-05 | Static: role/actionの型と、実装で網羅性を表現した箇所をtypecheck。実行時の保証ではない | typecheck exit |
| U-01 | R-02 | C-03,C-04,C-05 | Unit: viewer/editor × read/update と未知roleの拒否 | unit report |
| I-01 | R-01,R-06 | C-01,C-08 | HTTP Integration: 認証ポートのunauthenticated→401、unavailable→500、DB呼び出しなし。認証済みviewer等の主体・roleを任意body/query/headerで上書きできないこと（拒否または無視） | status/body, repository呼び出し観測 |
| I-02 | R-03,R-06 | C-02,C-07 | HTTP + real DB: 同一resourceIdかつ異なるnameのA/B fixtureでGETの対象値を確認。所属なし・対象不在（他組織にのみ存在）のGET/PATCHが同一404 body、全対象行不変 | status/body, DB before/after |
| I-03 | R-02,R-03,R-04 | C-03,C-04,C-05,C-07 | HTTP + real DB: viewer/editorの許可参照、editor更新は対象1行のみ変更、同一IDの別組織行は不変。viewer拒否は全対象行不変。応答のid/nameと永続化を確認 | status/body, 独立SQLによる全fixture行のbefore/after |
| I-04 | R-04 | C-06,C-07 | HTTP + real DB: ID形式・bodyの型/欠落/未知field/正規化後長さ/NUL・孤立サロゲート・JSON構文・Content-Typeを代表値と境界値で検証。400 codeと全対象行不変、許可された正常値の正規化はI-03 | status/body, DB readback |
| I-05 | R-03,R-05,R-06 | C-02,C-08 | Integration: 実DBで制御されたcommit前失敗とrollback、500固定code、内部情報非開示。commit結果不明はportで確定失敗と区別した結果を注入し、500 UPDATE_OUTCOME_UNKNOWN・成功応答なし・自動再試行なしを検証（実DBでの結果不明再現・結果確定は対象外）。更新0件→404も確認 | status/body, DB state, 呼び出し回数 |
| U-02 | R-07 | G-01 | Unit: gate判定の欠落・重複・想定外・失敗・不正・skip | unit report |
| I-06 | R-07,R-08 | G-01,G-02,G-03 | Tooling integration: synthetic report、必須Test Case ID欠落、runner/job失敗、skip、artifact欠落・破損、run/commit/attempt不一致を用いた収集・判定・診断（実際のworkflow cancel/required checkはPhase 4で確認） | process exit, summary |
| E-01 | R-09 | C-09 | Browser E2E: UI導入かつ独自の画面契約がある場合のみ | trace on failure |

## Why these layers

Unitで全role/action分岐を担保し、Integrationでは代表的な許可・拒否がHTTPと実DBまで正しく接続されることを確認する。同じ分岐を全件ブラウザで再検証しない。DBの条件漏れはMockだけでは検出できない。DB失敗は制御されたテスト用の失敗条件で再現する。commit結果不明の応答契約はport境界で検証し、実DBでの結果確定や並行競合の保証とは区別する。DB readbackは検証対象Repositoryと独立したSQLで行い、同じtenantId条件漏れを期待値側に持ち込まない。

E-01は現時点でConditional（UI未採用）。それ以外はPhase 2〜4の予定。各Guarantee IDに実際のTest Case IDとテスト位置、結果、CI run URLを後続Phaseで追記し、実装済みと検証済みを区別する。未実行・skip・失敗の必須Test Caseを含む保証単位は保証済みと扱わない。実行単位との関係は[Test strategy](test-strategy.md)を参照。
