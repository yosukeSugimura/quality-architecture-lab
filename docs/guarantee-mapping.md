# Guarantee mapping

Status: Planned — 現時点の既存保証はなし。全行未実装。以下のIDは検証単位の計画であり、テスト件数の目標ではない。

| Check ID | Risk | Contract | Primary layer / boundary | Evidence |
| --- | --- | --- | --- | --- |
| S-01 | R-02 | C-03,C-04,C-05 | Static: role/actionの型と分岐を検査。実行時の保証ではない | typecheck exit |
| U-01 | R-02 | C-03,C-04,C-05 | Unit: viewer/editor × read/update と未知roleの拒否 | unit report |
| I-01 | R-01,R-06 | C-01 | HTTP Integration: 信頼境界と401、偽装body/headerを無視・拒否 | integration report |
| I-02 | R-03,R-06 | C-02,C-07 | HTTP + real DB: 同一resourceIdの別組織fixture、所属なしと不在の404 | status/body, DB before/after |
| I-03 | R-02,R-04 | C-03,C-04,C-05 | HTTP + real DB: 許可参照・更新、viewer拒否とDB不変 | status/body, DB readback |
| I-04 | R-04 | C-06,C-07 | HTTP + real DB: 不正入力400、更新されない | status/body, DB readback |
| I-05 | R-05,R-06 | C-08 | Integration: 制御されたcommit前DB失敗、rollback、500と内部情報非開示 | status/body, DB state |
| U-02 | R-07 | G-01,G-02 | Unit: gate判定の欠落・重複・失敗・不正・skip | unit report |
| I-06 | R-07,R-08 | G-01,G-02,G-03 | Tooling integration: synthetic reportと終了コード、artifact欠落を用いた判定・診断 | process exit, summary |
| E-01 | R-09 | C-09 | Browser E2E: UI導入かつ独自の画面契約がある場合のみ | trace on failure |

## Why these layers

Unitで全role/action分岐を担保し、Integrationでは代表的な許可・拒否がHTTPと実DBまで正しく接続されることを確認する。同じ分岐を全件ブラウザで再検証しない。DBの条件漏れはMockだけでは検出できない。DB失敗は制御されたテスト用の失敗条件で再現し、commit結果不明や並行競合の保証とは区別する。

E-01は現時点でConditional（UI未採用）。それ以外はPhase 2〜4の予定。各Check IDに実際のテスト位置、結果、CI run URLを後続Phaseで追記し、実装済みと検証済みを区別する。未実行・skip・失敗のCheckを保証済みと扱わない。
