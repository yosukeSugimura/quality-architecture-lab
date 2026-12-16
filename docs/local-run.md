# Local lab

Status: 実装案 / 実PostgreSQL・Docker起動検証待ち

前提: Node.js 22.16.0、npm、ローカルDocker daemon（Unix socket /var/run/docker.sock）。Dockerが利用できない環境ではDBを代替した成功扱いにしない。リモートDocker、共有DB、DATABASE_URLを使わない。

```sh
npm install --ignore-scripts
npm run typecheck
npm start
```

初回は依存取得・Dockerイメージ取得が発生し得る。lockfile未作成のため、直接依存以外の解決は固定されていない。lockfileは実際のnpm install後にレビューしてcommitする。上記は手順であり、実行済みEvidenceではない。

対話端末に表示されたloopback URLとviewer/editorの一時Bearer tokenを使用する。実際の値はローカルだけに留め、ログ・CI artifact・commitに含めない。

```sh
curl -H "Authorization: Bearer $VIEWER_TOKEN" "$LAB_URL/tenants/a/resources/same"
curl -X PATCH -H "Authorization: Bearer $EDITOR_TOKEN" -H 'Content-Type: application/json' -d '{"name":"Updated"}' "$LAB_URL/tenants/a/resources/same"
```

fixture: tenant a: viewer/editor、resource same=Alpha。tenant b: other、same=Beta、only-b=Only B。期待するContractはproduct-contract.mdを参照。Ctrl-CまたはSIGTERMで自身のコンテナとvolumeのみcleanupする。SIGKILLやdaemon障害時はcleanupを保証しない。残存時は docker ps -a で対象名と quality.lab.owner label を個別に確認し、所有するIDのみ削除する。共有環境で実行しない。

## 検証状態

- ソース実装: あり。
- npm install / lockfile / full typecheck: 未確認。
- Docker / 実PostgreSQL / SQL動作 / 正常・異常cleanup: 未確認。
- CI・保証単位の実テスト: 未実装。

## Phase 2 独立検証Workflow

[Phase 2 verification](../.github/workflows/phase2-verification.yml) はmainからの手動起動専用。GitHub-hosted Ubuntu runner上で依存解決・型検査・実DBのHTTP確認・接続条件の拒否・正常/制御された失敗後のCleanupを検証する。lockfile未登録の場合はrunnerで生成してartifactとして取得し、レビュー後に別途commitする。自動push、Deploy、共有環境接続、secrets参照はない。DBの起動経路はローカルと同じであり、追加のservice containerは使わない。

[検証コード](../verification/phase2.test.mjs) はPhase 2の起動確認に限定する。実接続先の差し替え、強制終了、起動途中の障害、commit結果不明、全Guarantee IDの網羅、merge制御は未検証。検証結果は実際のrunを確認後に記録する。
