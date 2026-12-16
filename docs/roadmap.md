# Roadmap

Status: Phase 2 pinned verification passed on previous runtime / security update rerun pending

| Phase | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| 1 | Contract / architecture / risks / mapping / strategy / ADR | 契約の曖昧さと対象外を明示。Risk→Contract→Guarantee IDが追跡可能。設計レビューで合意 | Complete / owner accepted |
| 2 | API・policy・repository・隔離DBの最小実装 | Contractに沿う実装、バージョン固定、ローカル起動・cleanup手順。認証境界とfixtureをレビュー | Pinned verification passed on previous runtime / security update rerun pending |
| 3 | Static・Unit・Integration | Mappingを実テストへ接続、許可/拒否/副作用/越境を検証。実行Evidence記録。UI/E2E必要性を判断 | Not started |
| 4 | CI・Quality Gate・Evidence | 必須結果の成功と欠落/失敗/skipの停止を検証。runner/reportとgateの境界を確認。安全な権限とartifact | Not started |
| 5 | Portfolio連携 | READMEから設計・実装・CI Evidenceに到達。公開情報のレビュー。未保証を明示 | Not started |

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
