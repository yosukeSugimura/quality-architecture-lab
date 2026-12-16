# ADR 0004 — Phase 2の最小実装

Status: Initial runtime verification passed / pinned rerun pending

- Node.js 22.16.0、TypeScript 5.8.3、標準 node:http、pg 8.16.3、PostgreSQL 16.9を選択。初回成功Run由来のlockfileとイメージdigestを固定済み。npm auditと固定後の再検証は未実施。Node.js/PostgreSQLの後続セキュリティ修正があるため、現行構成を安全性確認済みとは扱わない。詳細は[Phase 2 Evidence](../phase2-evidence.md)を参照。HTTP framework、DI Container、ORMは不要。
- 認証はローカル対話デモ専用のランダムなプロセス内Bearer token。信頼された主体を返すportの実装例であり、本番認証ではない。任意のrole/user headerを認証に使用しない。
- DBはローカルDocker daemonに限定し、実行ごとのコンテナ、ランダムな資格情報、loopback動的ポート、非superuser、所有識別子を使用する。DBの初期準備は所有コンテナ内で行う。接続後の読み取り照合が成功するまでfixtureを作らない。共有DB接続経路なし。
- Phase 2の独立検証はGitHub-hosted runnerから同一のDB起動経路を利用する。テストケースの体系化、Quality Gateは後続Phase。強制終了やDocker daemon障害でcleanupできない場合は、所有labelを確認して個別に回収する。全コンテナの一括削除は禁止。
- 本番向けHTTPサイズ制限、認証製品、負荷、運用監視はScope外。ローカルデモを外部公開しない。
