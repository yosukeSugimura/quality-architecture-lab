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
