# Roadmap

Status: Phase 1 design baseline / review pending

| Phase | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| 1 | Contract / architecture / risks / mapping / strategy / ADR | 契約の曖昧さと対象外を明示。Risk→Contract→Check IDが追跡可能。設計レビューで合意 | Draft |
| 2 | API・policy・repository・隔離DBの最小実装 | Contractに沿う実装、バージョン固定、ローカル起動・cleanup手順。認証境界とfixtureをレビュー | Not started |
| 3 | Static・Unit・Integration | Mappingを実テストへ接続、許可/拒否/副作用/越境を検証。実行Evidence記録。UI/E2E必要性を判断 | Not started |
| 4 | CI・Quality Gate・Evidence | 必須結果の成功と欠落/失敗/skipの停止を検証。runner/reportとgateの境界を確認。安全な権限とartifact | Not started |
| 5 | Portfolio連携 | READMEから設計・実装・CI Evidenceに到達。公開情報のレビュー。未保証を明示 | Not started |

## Phase 1 review checklist

- [ ] C-01〜C-08のHTTP semantics、認証と認可の境界を合意する。
- [ ] 同一resourceIdの越境fixtureと拒否時のDB不変を確認対象とする。
- [ ] C-08のcommit前失敗とcommit結果不明の扱いを区別する。
- [ ] UIを作る必要性を判断し、E-01は条件付きのまま扱う。
- [ ] G-01〜G-03の必須結果・CIの責務境界をレビューする。
- [ ] 技術選定と認証アダプタの具体化をPhase 2に委ねる。

Phaseを進める際は、既存の保証を確認し必要な差分のみ作る。完了は実装・実行・Evidenceの確認後に更新する。Phase 1文書のcommitはレビュー完了を意味しない。
