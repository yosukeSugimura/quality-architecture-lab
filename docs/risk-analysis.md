# Risk analysis

Status: Proposed / baseline before implementation

Severity: High = 越境・不正更新・誤った保証判定など重大な影響、Medium = 操作失敗・復旧や調査の遅延。Likelihoodは未計測のため評価しない。優先度は影響と設計上の露出から仮置きする。

| Risk | Failure Class / impact | Contract | Priority |
| --- | --- | --- | --- |
| R-01 | 認証なし・偽装主体の受理 | C-01 | High |
| R-02 | 不正role/action、viewerによる更新 | C-03,C-04,C-05 | High |
| R-03 | tenantId条件漏れ、別組織の同一IDを参照・更新 | C-02,C-07 | High |
| R-04 | 拒否による副作用・不正入力の永続化 | C-04,C-06,C-07 | High |
| R-05 | DB失敗を成功として返す、部分更新 | C-08 | High |
| R-06 | 存在の推測・内部情報の漏洩 | C-01,C-02,C-08 | High |
| R-07 | 必須の検証が未実行でもCI成功 | G-01,G-02 | High |
| R-08 | 調査に必要な情報がなく再現作業が増える | G-03 | Medium |
| R-09 | UIが拒否・異常を成功表示（UI導入時のみ） | C-09 | Medium |

G-01〜G-03はProduct Contractとは別の検証基盤の契約であり、[Test strategy](test-strategy.md)で定義する。

## Review questions

- 拒否と不在の区別は必要な情報だけを開示しているか。
- DB制約だけで認可を保証したと誤認していないか。
- 失敗・スキップ・結果欠落のどれをCIが異常と扱うか。
- 追加したいテストは既存の保証と重複していないか。

対象外のリスクは[Contract](product-contract.md)に明記。未解決の契約は実装で勝手に確定させない。
