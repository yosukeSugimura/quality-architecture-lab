# Product Contract

Status: Proposed / v0.1 — Phase 1 review

## Scope

同一アプリケーションを複数組織が利用し、組織内のリソースを参照・更新する。対象は認可とデータ分離。認証基盤そのものは対象外だが、信頼境界を明示する。

## Model

- User: 安定した userId を持つ。
- Membership: (tenantId, userId) を一意とし、role は viewer / editor のいずれか。
- Resource: (tenantId, resourceId) を一意とする。name を持つ。
- viewer: 自組織の参照のみ。editor: 自組織の参照・名称変更。
- 認証済み主体はサーバ側の認証アダプタから得る。リクエストの userId / role を信用しない。
- 初期メンバーシップ・リソースは隔離したテストDBにfixtureで投入する。管理API、招待、権限変更APIは作らない。

## API contract

GET /tenants/:tenantId/resources/:resourceId
PATCH /tenants/:tenantId/resources/:resourceId （JSON: name のみ、trim後1〜100文字。文字数はUnicodeコードポイントで数える）

| ID | 条件 | 結果 |
| --- | --- | --- |
| C-01 | 認証済み主体なし・無効な認証情報 | 401。リソースにアクセスしない |
| C-02 | 所属なし、または対象が指定組織内に存在しない | 404。対象の存在を開示しない |
| C-03 | viewer が所属組織の既存リソースをGET | 200。id/nameのみ |
| C-04 | viewer が所属組織の既存リソースをPATCH | 403。変更なし |
| C-05 | editor が所属組織の既存リソースをGET/PATCH | 200。PATCHは正規化済みnameを永続化し返す |
| C-06 | PATCH許可後、bodyが不正（欠落・型・長さ・未知フィールド） | 400。変更なし |
| C-07 | リソースの読み書き | tenantId と resourceId の両方で限定し、他組織に副作用を生じさせない |
| C-08 | DB失敗 | 500。内部情報を返さない。更新commit前の失敗はrollback。commit結果不明時は成功を断定せず再読込で確認する |
| C-09 | UI（後続Phaseで必要性を判断） | API成功時のみ更新成功を表示、拒否・異常時は成功を表示しない |

判定順: 認証 → membership → 組織内リソースの存在 → 操作権限 → PATCH入力検証 → 更新。形式的なHTTP/JSON構文解析の失敗はフレームワークの400とする。拒否レスポンスは固定の汎用エラー形式（codeのみ）とし、他組織の存在を示す情報を含めない。

## Non-goals / unresolved

本番認証、暗号鍵管理、管理画面、監査ログ、同時権限変更と更新の競合、分散トランザクション、負荷・可用性、外部サービスは対象外。認証アダプタの実装方法はPhase 2で決める。テスト用アダプタを本番相当の認証と呼ばない。同時更新のlost update対策はこの契約では保証しない。UIの導入はC-09の独立した価値を確認して決定する。

これらは架空のProductに対する提案であり、実装やテストより先にレビューする。
