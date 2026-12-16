# Local lab

Status: Phase 2 Complete — 更新済みRuntimeのGitHub Actions検証成功

前提: Node.js 22.24.0、npm、ローカルDocker daemon（Unix socket /var/run/docker.sock）。Dockerが利用できない環境ではDBを代替した成功扱いにしない。リモートDocker、共有DB、DATABASE_URLを使わない。PGで始まる環境変数とDATABASE_URLが存在する場合はfail closedで起動を拒否する。共有設定を変更せず、専用のクリーンなシェルから実行する。

```sh
npm ci --ignore-scripts
npm run typecheck
npm start
```

初回は依存取得・Dockerイメージ取得が発生し得る。package-lock.jsonとPostgreSQLイメージdigestを固定。npm ciでlockfileを再生成しない。旧Runtimeの固定後と更新後のGitHub Actions実行は成功。対話端末からのnpm start自体は未実行。

対話端末に表示されたloopback URLとviewer/editorの一時Bearer tokenを使用する。実際の値はローカルだけに留め、ログ・CI artifact・commitに含めない。

```sh
curl -H "Authorization: Bearer $VIEWER_TOKEN" "$LAB_URL/tenants/a/resources/same"
curl -X PATCH -H "Authorization: Bearer $EDITOR_TOKEN" -H 'Content-Type: application/json' -d '{"name":"Updated"}' "$LAB_URL/tenants/a/resources/same"
```

fixture: tenant a: viewer/editor、resource same=Alpha。tenant b: other、same=Beta、only-b=Only B。期待するContractはproduct-contract.mdを参照。Ctrl-CまたはSIGTERMで自身のコンテナとvolumeのみcleanupする。SIGKILLやdaemon障害時はcleanupを保証しない。残存時は docker ps -a で対象名と quality.lab.owner label を個別に確認し、所有するIDのみ削除する。共有環境で実行しない。

## 検証状態

- ソース実装: あり。
- 初回Runのnpm ci・full typecheck・実PostgreSQL・SQL動作・正常/制御された失敗時cleanup: 成功。
- 固定後の再実行とnpm audit: Run #2成功（旧Runtime、0 vulnerabilities）。
- Node.js 22.24.0 / PostgreSQL 16.16への更新後の検証: Run #3成功（3/3、npm audit 0件）。
- 全Guarantee IDの実テスト・Quality Gate: 未実装。

## Phase 2 独立検証Workflow

[Phase 2 verification](../.github/workflows/phase2-verification.yml) はmainからの手動起動専用。GitHub-hosted Ubuntu runner上で依存解決・型検査・実DBのHTTP確認・接続条件の拒否・正常/制御された失敗後のCleanupを検証する。固定済みlockfileのみをnpm ciで使用し、npm audit（moderate以上で失敗）を実施する。lockfile欠落・不一致は失敗とし、自動生成しない。自動push、Deploy、共有環境接続、secrets参照はない。DBの起動経路はローカルと同じであり、追加のservice containerは使わない。

[検証コード](../verification/phase2.test.mjs) はPhase 2の起動確認に限定する。実接続先の差し替え、強制終了、起動途中の障害、commit結果不明、全Guarantee IDの網羅、merge制御は未検証。最終検証結果と未保証範囲は[Phase 2 Evidence](phase2-evidence.md)を参照。
