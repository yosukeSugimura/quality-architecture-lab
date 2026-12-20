# Test strategy

Status: Reviewed / owner accepted

## Layer selection

Static → Unit → Integration → 必要最小限のE2E。これは重要度の順位ではなく、リスクを十分に検出できる最小の責務境界を探す順序。既存保証との重複は[Mapping](guarantee-mapping.md)でレビューする。

- Static: typecheck。lintは有効なルールが明確になってから導入。
- Unit: policy、gateの純粋なロジック。I/Oを不要にし、高速に再検証できること。
- Integration: HTTP adapter + use case + 実DB。専用fixture、独立したDB、終了時cleanup。DBの状態も検証する。
- E2E: UIを導入し独立した画面契約がある場合のみ。単体・結合で保証できる認可分岐は重複させない。
- Release Smoke: Deployのない現段階では未定義。PR gateをRelease Smokeと呼ばない。

## Verification infrastructure contracts

| ID | Contract |
| --- | --- |
| G-01 | PRの必須チェック一覧を明示し、正規化された必須実行結果の集合を判定する。欠落・重複・想定外・不正・失敗・skipなら通過させない（純粋な判定責務） |
| G-02 | 収集・検証責務。runner終了コード、job結果、reportの構文・schema、当該run/commit/attemptへの紐付け、期待Test Case IDとの照合を確認し、正規化結果をG-01へ渡す。収集異常も失敗として伝播し、成功を捏造しない |
| G-03 | 失敗したGuarantee ID / Test Case ID / Job ID（取得可能な範囲）、判定理由、run/commit/attempt、失敗箇所の記録を残す。秘密情報・認証情報・実データは含めない |
| G-04 | Reporting Projection。G-03の判定（gate.json）を正本として、Job実行・Case観測・Evidence検証・Guarantee・Mergeの状態を区別して表示する（人間向けの Job Summary と、AI向けの ai-context.json は同じ Report の投影）。合否を再判定しない。判定がない・別Runのものなら成功と表示しない。Gateが検証していない観測を保証確認済みに数えない。件数をPlanから導出し二重計上しない。外部由来の文字列で表示を改ざんさせない。Reportingの失敗はGateの判定・Merge条件と独立（[Reporting contract](reporting-contract.md)） |

## Identifier and evidence model

- Guarantee ID（例: I-03）は設計上の保証単位。[Mapping](guarantee-mapping.md)が正本。
- Test Case IDは個別の実行可能な検証に付ける安定ID。Phase 3で必須の対応表を定義し、実行結果から期待集合を逆算しない。1保証単位に複数の必須Caseがある場合は全件の成功が必要。StaticはTest Caseと区別した必須check IDを用いる。
- Job IDは実行・収集単位。Job成功だけでGuarantee成功とはしない。Gate自身の検証をGateの自己申告だけに依存させず、独立した必須job結果を確認する。
- 期待集合はレビュー対象の設定から取得し、対象commitのplanと照合する。計画の不正変更を防ぐレビュー方針はPhase 4で定義する。悪意あるPRが任意のコード・reportを改ざんすることへの完全な真正性保証はScope外。

## CI design (Phase 4)

```mermaid
flowchart TD
    PR --> S[Static]
    PR --> U[Unit]
    PR --> I[Integration / isolated DB]
    S --> G[Quality Gate]
    U --> G
    I --> G
    G -->|all required checks valid and passed| P[Pass]
    G -->|missing / invalid / failed / skipped| F[Fail + diagnostic evidence]
```

Gate jobは依存jobの失敗・skipも評価できる条件で起動する。workflow全体がcancelされた場合は通過と扱わない（required check設定を含めて検証する）。必須対象はrunnerの計画とreportの照合を設計し、単なるファイル存在確認や自己申告の成功だけに依存しない。既存の公開gateサンプルは参考とするが、runner/CIの保証まで提供しているとは扱わない。

## Developer workflow

変更対象に応じてローカルで小さな範囲を再検証する。PRの必須チェックをローカルの選択実行で置き換えない。失敗時は判定理由から環境準備・実行・集計のどこが壊れたか切り分ける。最終的なmerge制御はPhase 4で設定と動作を確認する。

## Safety

[ADR 0003](decisions/0003-execution-safety.md)に従う。Deploy、クラウド認証、共有DB・業務外部APIへの書き込みなし。専用DBの初期化前に安全条件を検証する。検証結果は実行後にのみ記載する。

## Phase 4 implementation handoff

[Phase 4 plan](phase4-plan.md) specifies the minimal implementation and distinct G-01/G-02/G-03 responsibilities. Phase 3 baseline is [M3 final evidence](phase3-m3.md). No change to Product Contract or required-check enforcement yet.
