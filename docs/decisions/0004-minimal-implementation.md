# ADR 0004 — Phase 2の最小実装

Status: Pinned rerun passed on previous runtime / updated runtime verification pending

- Node.js 22.24.0、TypeScript 5.8.3、標準 node:http、pg 8.16.3、PostgreSQL 16.16を選択。旧Runtimeの固定後検証はRun #2成功。セキュリティ修正済みの同一majorへ更新し公式イメージdigestを固定。依存パッケージの解決結果は変更なし。更新後の実行検証は未実施。詳細は[Phase 2 Evidence](../phase2-evidence.md)を参照。HTTP framework、DI Container、ORMは不要。
- 認証はローカル対話デモ専用のランダムなプロセス内Bearer token。信頼された主体を返すportの実装例であり、本番認証ではない。任意のrole/user headerを認証に使用しない。
- DBはローカルDocker daemonに限定し、実行ごとのコンテナ、ランダムな資格情報、loopback動的ポート、非superuser、所有識別子を使用する。DBの初期準備は所有コンテナ内で行う。接続後の読み取り照合が成功するまでfixtureを作らない。共有DB接続経路なし。
- Phase 2の独立検証はGitHub-hosted runnerから同一のDB起動経路を利用する。テストケースの体系化、Quality Gateは後続Phase。強制終了やDocker daemon障害でcleanupできない場合は、所有labelを確認して個別に回収する。全コンテナの一括削除は禁止。
- 本番向けHTTPサイズ制限、認証製品、負荷、運用監視はScope外。ローカルデモを外部公開しない。
