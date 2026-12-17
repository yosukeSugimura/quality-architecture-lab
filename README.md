# Quality Architecture Lab

> 必要な品質を維持しながら、不要な検証・保守・調査を減らす。

架空のマルチテナント型リソース管理APIを題材に、Risk / ContractからTest Strategy、CI、Evidenceまでを設計・検証する個人の技術実験です。勤務先のコード、データ、内部仕様は使用しません。

**Status: Phase 2 Complete（2026-12-16） / Phase 3 Complete（2026-12-16） / Phase 4 Milestones A/B Complete.** 同一commitの5経路でProduct 83 Case、Static 1、Safety 11の必須95項目が成功。7 Product GuaranteeのEvidenceと重複整理を確認済み。Phase 4の純粋なGate判定とU-02の18 Case・Artifact照合を完了。Collector / Diagnosticの26 Caseも固定Runtimeで検証済み。CI統合・merge制御は未実装。

## 読む順序

1. [Product Contract](docs/product-contract.md) — 何が正しいか
2. [Architecture](docs/architecture.md) — 責務と信頼境界
3. [Risk analysis](docs/risk-analysis.md) — 何が壊れると困るか
4. [Guarantee mapping](docs/guarantee-mapping.md) — どこで何を保証するか
5. [Test strategy](docs/test-strategy.md) — 最小の検証と判定・調査
6. [Roadmap](docs/roadmap.md) — 実装順序と完了条件
7. [Phase 3 plan](docs/phase3-plan.md) — 保証単位を実行可能なテストへ接続する計画
8. [M1 Evidence](docs/phase3-m1.md) / [M2 plan](docs/phase3-m2.md)
9. [Phase 3 final evidence](docs/phase3-m3.md)
10. [Phase 4 Quality Gate plan](docs/phase4-plan.md)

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

Milestone B Complete: 26 required I-06 cases Verified; [B final evidence](docs/phase4-b.md). Existing Product/Safety archive compatibility and actual CI integration are C work. D not implemented.
