# Product Contract

Status: Reviewed / v0.3 — Phase 1 technical baseline; owner acceptance pending

## Scope

同一アプリケーションを複数組織が利用し、組織内のリソースを参照・更新する。対象は認可とデータ分離。認証基盤そのものは対象外だが、信頼境界を明示する。

## Model

- User: 安定した userId を持つ。
- Membership: (tenantId, userId) を一意とし、role は viewer / editor のいずれか。
- Resource: (tenantId, resourceId) を一意とする。name を持つ。
- viewer: 自組織の参照のみ。editor: 自組織の参照・名称変更。
- 認証済み主体はサーバ側の認証アダプタから得る。認証ポートは authenticated(userId) / unauthenticated / unavailable を返す。主体の検証はポートの外側の責務であり、アプリケーションはその結果のみを使用する。任意の body・query・header の userId / role で主体や権限を上書きできない。認証用として明示した入力をアダプタが処理することとは区別する。role はDBのmembershipから取得する。
- 初期メンバーシップ・リソースは隔離したテストDBにfixtureで投入する。管理API、招待、権限変更APIは作らない。

## API contract

- `GET /tenants/:tenantId/resources/:resourceId`
- `PATCH /tenants/:tenantId/resources/:resourceId`（Content-Type: application/json。JSON object に name のみ必須（重複キーはパーサの最終値を採用し、その結果を検証する）。string を ECMAScript trim で正規化し、Unicodeコードポイントで1〜100文字。NULおよび孤立サロゲートは拒否。null・配列・未知フィールドも拒否。）
- tenantId / resourceId はURLデコード後、ASCII英数字・ハイフン・アンダースコアの1〜64文字。形式不正は400。大小文字は区別する。
- 成功は200、JSON `{ "id": "resourceId", "name": "normalized name" }`（id/nameのみ）。エラーはJSON `{ "code": "..." }` のみ。フレームワークの構文エラーも同形式に変換する。未対応メソッド・パスの挙動は本Contractの対象外。

| ID | 条件 | 結果 |
| --- | --- | --- |
| C-01 | 認証ポートが unauthenticated を返す | 401 `UNAUTHENTICATED`。membership/resourceにアクセスしない。任意の入力による主体上書きも許さない |
| C-02 | 所属なし、または対象が指定組織内に存在しない | 404 `NOT_FOUND`。両条件で同じstatus/body。対象の存在を開示しない |
| C-03 | viewer が所属組織の既存リソースをGET | 200。id/nameのみ |
| C-04 | viewer が所属組織の既存リソースをPATCH、または未知roleで既存リソースを操作 | 403 `FORBIDDEN`。変更なし |
| C-05 | editor が所属組織の既存リソースをGET/PATCH | 200。GET/PATCHともid/nameのみ。PATCHは正規化済みnameを永続化し返す |
| C-06 | PATCH許可後、bodyが不正、または認証後にID形式が不正 | 400 `INVALID_INPUT`。変更なし |
| C-07 | リソースの読み書き | tenantId と resourceId の両方で限定。GETは対象の値のみ返す。PATCH成功は指定した1行だけ更新し、拒否・不在では全行不変。他組織の同一IDを対象として読み出さず、更新しない（物理的なDBの走査方法は契約外） |
| C-08 | DB失敗、または認証ポート unavailable | 500 `INTERNAL_ERROR`。内部情報を返さない。commit前の失敗はrollback。commit結果不明時は500 `UPDATE_OUTCOME_UNKNOWN`（応答可能な場合）。更新の有無は断定せず、自動再試行しない |
| C-09 | UI（後続Phaseで必要性を判断） | API成功時のみ更新成功を表示、拒否・異常時は成功を表示しない |

判定順: 認証 → ID形式 → membership → 組織内リソースの存在 → 操作権限 → PATCH入力検証 → 更新。HTTP/JSON構文解析の失敗やPATCHの非JSON Content-Typeは前段で400 `INVALID_INPUT` として扱い、DBへ到達させない。認可policyは明示的に許可したrole/action以外をdefault denyとする（未知actionは内部policyの契約であり、未対応HTTPメソッドの仕様ではない）。更新対象が途中で消失し0件の場合は404 `NOT_FOUND`。拒否レスポンスは他組織の存在を示す情報を含めない。

## Non-goals / unresolved

本番認証（token署名・期限・真正性・認証製品の検証）、暗号鍵管理、管理画面、監査ログ、同時権限変更と更新の競合、分散トランザクション、負荷・可用性、外部サービスは対象外。認証アダプタの実装方法はPhase 2で決める。テスト用アダプタを本番相当の認証と呼ばない。同時更新のlost update対策、commit結果不明時の結果確定・自動復旧・再読込による当該commitの証明は保証しない。クライアントへの結果通知が途絶えた場合も成功は保証しない。UIの導入はC-09の独立した価値を確認して決定する。

これらは架空のProductに対する提案であり、実装やテストより先にレビューする。
