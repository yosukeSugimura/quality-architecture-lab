# Test strategy

Status: Proposed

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
| G-01 | PRの必須チェック一覧を明示し、各チェックの実行結果が欠落・重複・不正・失敗・skipなら通過させない |
| G-02 | runner終了コード、job結果、reportの読み取り可能性、当該run/commitへの紐付け、必須対象の実行を確認する。欠落時も判定が失敗する経路を検証する |
| G-03 | 失敗したCheck ID、判定理由、run/commit、失敗箇所の記録を残す。秘密情報・認証情報・実データは含めない |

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

[ADR 0003](decisions/0003-execution-safety.md)に従う。Deploy、クラウド認証、共有DB・外部APIへの書き込みなし。検証結果は実行後にのみ記載する。
