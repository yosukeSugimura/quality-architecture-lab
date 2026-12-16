# Quality Architecture Lab

> 必要な品質を維持しながら、不要な検証・保守・調査を減らす。

架空のマルチテナント型リソース管理APIを題材に、Risk / ContractからTest Strategy、CI、Evidenceまでを設計・検証する個人の技術実験です。勤務先のコード、データ、内部仕様は使用しません。

**Status: Phase 2 Complete（2026-12-16） / Phase 3 M0 Complete / M1 Complete / M2a Complete / M2b Complete / M2c Complete / M3 migration implemented / same-commit verification pending.** 最小実装と固定Runtimeでの代表的な実DB検証は成功。Phase 3のStatic/Unitは必須Case照合とArtifact検証まで完了。HTTP/Port Integrationは必須Case照合・Artifact確認まで完了、実DB IntegrationのI-02/I-03/I-04はEvidence照合まで完了、I-05の実DB Failure PathもEvidence照合まで完了、重複整理は実装済み、同一commitの全体検証はM3で実行待ち、Phase 4のQuality Gateは未実装。全Contractの保証済みを意味しない。

## 読む順序

1. [Product Contract](docs/product-contract.md) — 何が正しいか
2. [Architecture](docs/architecture.md) — 責務と信頼境界
3. [Risk analysis](docs/risk-analysis.md) — 何が壊れると困るか
4. [Guarantee mapping](docs/guarantee-mapping.md) — どこで何を保証するか
5. [Test strategy](docs/test-strategy.md) — 最小の検証と判定・調査
6. [Roadmap](docs/roadmap.md) — 実装順序と完了条件
7. [Phase 3 plan](docs/phase3-plan.md) — 保証単位を実行可能なテストへ接続する計画
8. [M1 Evidence](docs/phase3-m1.md) / [M2 plan](docs/phase3-m2.md)
9. [M3 migration / full verification](docs/phase3-m3.md)

## 実装

[ローカル起動手順](docs/local-run.md) / [技術選定](docs/decisions/0004-minimal-implementation.md) / [Phase 2 Evidence](docs/phase2-evidence.md)

## 設計判断

- [ADR 0001: Scope](docs/decisions/0001-project-scope.md)
- [ADR 0002: Test layer selection](docs/decisions/0002-test-layer-selection.md)
- [ADR 0003: Execution safety](docs/decisions/0003-execution-safety.md)

## 原則

- テスト件数ではなく、契約とFailure Classに対する保証を評価する。
- 既存の保証を確認し、最小の適切なレイヤーを選ぶ。
- CIが成功しても必要な検証が実行されたとは限らない。判定条件とEvidenceを設計する。
- 仕様が曖昧なら期待値を発明せず、契約をレビューする。
- 共有環境の変更やDeployを検証経路に含めない。

[Portfolio](https://yosukesugimura.github.io/portfolio/)
