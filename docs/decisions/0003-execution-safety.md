# ADR 0003 — 検証経路を状態変更のある運用から分離する

Status: Proposed

## Context
テスト目的でも、workflowやスクリプトがDeploy、Migration、共有環境への書き込みを呼び出すと、品質保証活動自体が事故原因になる。

## Decision
CIは一時的なrunnerと専用のテストDBで完結させる。テスト用schemaの初期化・fixture・cleanupはそのDBだけで許可する。共有環境・外部サービス・クラウドへの接続なし。接続先を明示的に検証し、想定外の接続先では停止する。CI権限は原則contents: read、未信頼PRにsecretsを渡さない。workflowの定義・呼び出し先・副作用をレビューする。ログとartifactは機密を含めない。

## Alternatives
共有DBの流用: 準備は容易でもデータ干渉と事故リスクがある。Deploy workflowの再利用: 検証の独立性が失われる。

## Consequences
初期化・cleanupの設計が必要。失敗時にリソースが残らないことを後続Phaseで確認する。本ADRは実行許可や設定済みの証拠ではない。
