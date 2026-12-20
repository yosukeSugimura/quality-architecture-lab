# Roadmap

Status: Phase 2 Complete (2026-12-16) / Phase 3 Complete / Phase 4 Complete (2026-12-17) / Phase 5 — see [Phase 5](phase5.md)

| Phase | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| 1 | Contract / architecture / risks / mapping / strategy / ADR | 契約の曖昧さと対象外を明示。Risk→Contract→Guarantee IDが追跡可能。設計レビューで合意 | Complete / owner accepted |
| 2 | API・policy・repository・隔離DBの最小実装 | Contractに沿う実装、バージョン固定、ローカル起動・cleanup手順。認証境界とfixtureをレビュー | Complete — [Run #3 evidence](phase2-evidence.md) |
| 3 | Static・Unit・Integration | Mappingを実テストへ接続、許可/拒否/副作用/越境を検証。実行Evidence記録。UI/E2E必要性を判断 | Complete — [M3 final evidence](phase3-m3.md) |
| 4 | CI・Quality Gate・Evidence | 必須結果の成功と欠落/失敗/skipの停止を検証。runner/reportとgateの境界を確認。安全な権限とartifact | A/B Complete; C Complete — Run 50051188942, 141/141 ([C](phase4-c.md)); D Complete — ruleset enforced and observed ([D](phase4-d.md)) — [Phase 4 plan](phase4-plan.md) |
| 5 | Human-Centered Quality Observability + Portfolio連携 | Gateの判定を正本に、状態を区別したReport（Step Summary・HTML Dashboard・JSON）、Traceability、Failure Explorer、履歴。Reportingの自己検証（U-03 / I-07）。公開Snapshotのレビュー。未保証を明示 | [Phase 5](phase5.md) |

## Phase 1 review checklist

- [x] C-01〜C-08のHTTP semantics、認証と認可の境界を文書化・オーナー承認済み。
- [x] 同一resourceIdの越境fixture、許可更新の別組織不変、拒否時の全対象行不変を確認対象とする。
- [x] C-08のcommit前失敗とcommit結果不明の応答・保証範囲を区別する。
- [x] UIは初期Scope外、E-01は条件付きのまま扱う。
- [x] G-01〜G-03の判定・収集・Evidenceと識別子を区別する。
- [x] ADR 0003でDB初期化の必須安全条件を定義する。
- [x] Guarantee IDの用語統一、未知actionの拒否、Risk×Contract単位の対応確認を完了。
- [x] Phase 1の技術レビューを実施し、実装を妨げる設計上のBlockerなしと判定。
- [x] オーナーが設計を承認し、Phase 2着手を許可した。
- [x] 技術選定と認証アダプタの具体化はPhase 2に委ねる。

Phaseを進める際は、既存の保証を確認し必要な差分のみ作る。完了は実装・実行・Evidenceの確認後に更新する。Phase 1の技術レビューは設計資料のみを対象とし、実装やCIの保証済みを意味しない。Phase 2では認証portの具体化、専用DBの接続前・接続後の安全条件、非superuser権限、正常・失敗時cleanupを実装・検証する。

## Phase 2 acceptance (2026-12-16)

- [x] 最小API・policy・repository・隔離DBの実装と責務境界レビュー。
- [x] Node 22.24.0、PostgreSQL 16.16 digest、lockfileの固定。npm ci / audit / full typecheck 成功。
- [x] Run #3の実DB起動、代表HTTP契約、独立SQLによる状態確認、制約違反、正常・制御された失敗時cleanup成功。
- [x] 実行結果・未保証範囲を[Evidence](phase2-evidence.md)に記録。オーナーの完了指示に基づきPhase 2を閉じる。

完了範囲は最小実装と基準となる検証経路。個別Guaranteeの全Case成功、実接続差し替え、再接続時の識別検証、起動途中の失敗・中断、対話デモ入口の実行、全volumeの残存確認は完了条件として実証済みではない。Phase 3の先行安全性レビューで対応し、未確認事項を保証済みとしない。Phase 2時点の未保証事項はM0で一部補完した。[M0 Evidence](phase3-m0.md)に記録された範囲でM0完了。M1は[Evidence](phase3-m1.md)で必須25項目を照合し完了。M2aは[最終Evidence](phase3-m2a.md)を照合し完了。M2bは[最終Evidence](phase3-m2b.md)照合を完了。M2cは[最終Evidence](phase3-m2c.md)照合を完了。M3の重複整理と同一commit全体検証は完了。[最終Evidence](phase3-m3.md)。Phase 4 Aは実行・独立Artifact照合を完了。[A final evidence](phase4-a.md)。

Milestone B Complete: 26 required I-06 cases Verified; [B final evidence](phase4-b.md). Existing Product/Safety archive compatibility and actual CI integration are C work. D not implemented.
