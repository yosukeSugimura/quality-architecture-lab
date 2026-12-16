# ADR 0003 — 検証経路を状態変更のある運用から分離する

Status: Reviewed / owner accepted

## Context
テスト目的でも、workflowやスクリプトがDeploy、Migration、共有環境への書き込みを呼び出すと、品質保証活動自体が事故原因になる。

## Decision
CIは一時的なrunnerと専用のテストDBで完結させる。テスト用schemaの初期化・fixture・cleanupはそのDBだけで許可する。共有環境・業務外部サービス・クラウドへの接続なし（依存取得・GitHubのCI artifact等は別途許可された基盤通信）。接続先を明示的に検証し、想定外の接続先では停止する。CI権限は原則contents: read、未信頼PRにsecretsを渡さない。workflowの定義・呼び出し先・副作用をレビューする。ログとartifactは機密を含めない。

## 実行前の必須安全条件（Phase 2で実装）

- テスト用runnerが起動・所有する使い捨てPostgreSQLのみ。ローカルは専用コンテナのloopback公開ポート、CIは専用の使い捨てGitHub-hosted runnerが明示的に起動・所有するコンテナへのloopback経路に限定する。service containerに変更する場合も同等の隔離・所有確認を要求する。任意の環境変数URLへの接続を許さない。
- 起動した環境から得たhost/port/database/userと実行単位の識別子を接続設定に使用し、外部指定の接続情報と混ぜない。接続前に許可された設定と照合し、不一致・不足なら停止。接続後は読み取りでDB名・role・隔離環境の識別情報を照合し、確認できない場合は書き込みを禁止する。識別情報だけで安全と判断しない。
- 専用の非superuser roleを使い、他DB・共有schema・クラウド権限を与えない。schema初期化・fixture・cleanupは所有する一時環境に限定し、任意のDB名を受け取ってDROPしない。
- 失敗・中断時も所有するコンテナと一時データのみを破棄する。接続先不一致時に初期化へ到達しないこと、cleanupが正常・失敗時に機能することを後続Phaseで検証する。NODE_ENV=testや名前のprefixだけで許可しない。

## Alternatives
共有DBの流用: 準備は容易でもデータ干渉と事故リスクがある。Deploy workflowの再利用: 検証の独立性が失われる。

## Consequences
初期化・cleanupの設計が必要。失敗時にリソースが残らないことを後続Phaseで確認する。本ADRは実行許可や設定済みの証拠ではない。
