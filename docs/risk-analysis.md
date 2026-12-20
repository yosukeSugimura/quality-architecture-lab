# Risk analysis

Status: Reviewed / owner accepted / baseline before implementation

Severity: High = 越境・不正更新・誤った保証判定など重大な影響、Medium = 操作失敗・復旧や調査の遅延。Likelihoodは未計測のため評価しない。優先度は影響と設計上の露出から仮置きする。

| Risk | Failure Class / impact | Contract | Priority |
| --- | --- | --- | --- |
| R-01 | 認証ポートが主体を返さないのに処理する・任意入力による主体上書き | C-01,C-08 | High |
| R-02 | 不正role/action、viewerによる更新、正当な操作の誤拒否 | C-03,C-04,C-05 | High |
| R-03 | tenantId条件漏れ、別組織の同一IDを参照・更新 | C-02,C-03,C-05,C-07 | High |
| R-04 | 拒否による副作用・不正入力の永続化（ID形式・JSON境界を含む） | C-04,C-06,C-07 | High |
| R-05 | DB失敗・commit結果不明を成功として返す、commit前の失敗で部分更新、更新0件を成功扱い | C-02,C-08 | High |
| R-06 | 存在の推測・内部情報の漏洩 | C-01,C-02,C-08 | High |
| R-07 | 必須の検証が未実行でもCI成功 | G-01,G-02 | High |
| R-08 | 調査に必要な情報がなく再現作業が増える、秘密情報がEvidenceに残る | G-03 | Medium |
| R-09 | UIが拒否・異常を成功表示（UI導入時のみ） | C-09 | Medium |
| R-10 | 品質状態の誤表示: 不完全・別RunのEvidenceを成功や保証確認済みとして表示、未確認と失敗の混同、件数の二重計上、外部由来の文字列による表示の改ざん。人間が誤った判断・調査をする | G-04 | Medium |

G-01〜G-04はProduct Contractとは別の検証基盤の契約であり、[Test strategy](test-strategy.md)で定義する。R-10とG-04はPhase 5（Quality Observability）で追加した。R-10はMerge Enforcement自体を弱めない（Gateの判定とRulesetは独立している）が、人間の判断と調査を誤らせるためMediumとする。詳細は[Reporting contract](reporting-contract.md)。

## Review questions

- 拒否と不在の区別は必要な情報だけを開示しているか。
- DB制約だけで認可を保証したと誤認していないか。
- 失敗・スキップ・結果欠落のどれをCIが異常と扱うか。
- 追加したいテストは既存の保証と重複していないか。

検証環境への誤接続はProduct Riskと区別し、実行前の必須安全条件として[ADR 0003](decisions/0003-execution-safety.md)で管理する。

対象外のリスクは[Contract](product-contract.md)に明記。未解決の契約は実装で勝手に確定させない。
