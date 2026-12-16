# ADR 0001 — 小規模な認可APIを題材にする

Status: Reviewed / owner acceptance pending

## Context
品質保証の設計判断を、勤務先の仕様やコードに依存せず公開したい。大規模なアプリケーションを作ると、品質設計より機能実装の工数が主となる。

## Decision
マルチテナント型リソースのGET/PATCHとviewer/editor認可に限定する。PostgreSQLを候補とし、tenant境界と実際の保存を検証する。UIは初期Scope外、必要性に応じて追加する。

## Alternatives
純粋関数だけ: 高速だがAPI/DB境界を示せない。フルスタック業務アプリ: 実装量と保守が増え、主目的から逸脱しやすい。

## Consequences
小さな題材で認可・分離・副作用・判定を扱える。実際の認証製品、運用負荷、並行権限変更、commit結果不明時の結果確定・自動復旧などは保証しない。[Contract](../product-contract.md)参照。
