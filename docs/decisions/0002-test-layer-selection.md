# ADR 0002 — RiskとContractに対して最小のレイヤーを選ぶ

Status: Reviewed / owner acceptance pending

## Context
E2Eは画面を含む接続の検証に有効だが、分岐の全網羅を担わせると保守・再実行・調査の負担が増える。

## Decision
role/actionはUnit、HTTPと永続化の境界はIntegration、UI独自のContractがあれば必要最小限のE2E。Staticを先行し、既存保証が足りている場合は追加しない。実DBでSQL条件漏れと副作用を検証する。

## Alternatives
全ケースE2E: 広い範囲を通るが故障箇所を特定しにくい。Unitのみ: DB条件やHTTP接続の不整合を見逃す。

## Consequences
レイヤー間で同じ振る舞いを検証する場合も、異なるFailure Classのためか説明する。実DBの起動とcleanupのコストは受け入れる。実行時間や有効性を未計測のまま成果として主張しない。[Mapping](../guarantee-mapping.md)参照。
