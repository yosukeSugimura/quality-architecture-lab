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

## 現行の検証経路

Phase 2およびM0〜M2cの各milestoneの実行Evidenceは記録済み。[M3](phase3-m3.md)の同一commit検証・独立Artifact照合は完了。全8 Scopeを1回のRunで実行する統合Quality Gateは[Phase 4 C](phase4-c.md)で検証済み（Run 50051188942、141/141）。対話デモの実端末起動は未検証。

| Scope | Command | Workflow |
| --- | --- | --- |
| Static | npm run typecheck | [M1 Static and Unit](../.github/workflows/m1-static-unit.yml) |
| Unit | npm run test:unit | M1 |
| HTTP / Port | npm run test:integration:port | [M2a](../.github/workflows/m2a-http-port.yml) |
| HTTP / Real DB | npm run test:integration:db | [M2b](../.github/workflows/m2b-real-db.yml) |
| Transaction / Failure | npm run test:integration:db-failure | [M2c](../.github/workflows/m2c-db-failure.yml) |
| Infrastructure safety | node --experimental-strip-types --test --test-reporter=tap verification/safety.test.mjs | [M0 Safety Verification](../.github/workflows/phase2-verification.yml) |
| Gate unit / integration | npm run test:unit:gate / npm run test:integration:gate | [Phase 4 A](../.github/workflows/phase4-a-gate-unit.yml) / [B](../.github/workflows/phase4-b-gate-integration.yml) |
| Report unit / integration | npm run test:unit:report / npm run test:integration:report | Quality Gate only (Phase 5) |
| All ten scopes + final gate + report | — | [Quality Gate](../.github/workflows/quality-gate.yml) (PR to main or manual from main; see [C](phase4-c.md), [D](phase4-d.md), [Phase 5](phase5.md)) |

Static/Unit/HTTP PortはDocker不要。実DB/safetyは専用の静かなローカルDocker runnerまたはGitHub-hosted runnerに限定。共有Docker環境ではinventory比較も実行しない。実DB系のローカル選択実行前に固定imageの取得・digest確認が必要。npm auditはM0経路で維持する。旧Phase 2 workflowのファイル名は歴史的URLを保つため維持し、表示名と実行対象だけ更新した。旧検証の実行結果は[Phase 2 Evidence](phase2-evidence.md)と[M0 Evidence](phase3-m0.md)参照。現在の手動workflowはmainのみ、contents: read、Deploy/共有DB/secretsなし。詳細な全体検証手順は[M3](phase3-m3.md)。

## Phase 4 A focused verification

`npm run typecheck` and `npm run test:unit:gate` on the fixed Node/dependency environment. No Docker, DB or external service needed for the gate tests. Existing product unit command and manual workflows unchanged. This is a selected run, not a PR gate. See [A review](phase4-a.md).
