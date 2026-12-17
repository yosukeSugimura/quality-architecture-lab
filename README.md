# Quality Architecture Lab

> 必要な品質を維持しながら、不要な検証・保守・調査を減らす。

架空のマルチテナント型リソース管理API（GET/PATCH、viewer/editor認可、テナント分離）を題材に、**Risk → Contract → Guarantee → Test Strategy → Test → Execution → Evidence → Quality Gate → Merge Contract** を一続きの構造として設計・実装・検証する個人の技術実験です。勤務先のコード、データ、内部仕様は使用していません。

題材のAPIは意図的に小さくしています。成果として示したいのは機能やテスト件数ではありません。次の判断を、実行できるコードと検証可能なEvidenceで示すことです。

- 何が壊れると困るかを先に定義し、それぞれを**どの層で一度だけ**保証するか決める
- 「CIが緑」と「必要な検証がすべて実行され成功した」を区別し、後者だけを通す
- 検証そのものが事故の原因にならないよう、隔離・所有確認・Cleanupを先に設計する
- 保証済みと未保証を書き分ける

## Current status (2026-12-17)

| Phase | 内容 | Status |
| --- | --- | --- |
| 1 | Contract / Risk / Guarantee mapping / Test strategy / ADR | Complete |
| 2 | 最小API・隔離DB・固定Runtime | Complete — [Evidence](docs/phase2-evidence.md) |
| 3 | Static / Unit / Integration（7 Product Guarantee, 95項目） | Complete — 同一commit検証 [M3](docs/phase3-m3.md) |
| 4 A | G-01 純粋なGate判定（U-02, 18 Case） | Complete — [A](docs/phase4-a.md) |
| 4 B | G-02/G-03 収集・診断（I-06, 26 Case） | Complete — [B](docs/phase4-b.md) |
| 4 C | 8 Jobを統合したQuality Gate（必須141項目） | Complete — 同一commit・単一Runで141/141成功、9 Artifact独立検証 [C](docs/phase4-c.md) |
| 4 D | Merge Contract（PR必須Check + Ruleset） | **一部検証済み。** 実PRでGateの成功、テスト失敗・static失敗時のskip・Artifact欠落の検出を確認。**Rulesetは未適用のため、Merge拒否は未検証** — [D](docs/phase4-d.md) |

**現時点でMerge Enforcementは有効ではありません。** Quality Gateは、手動実行（Run [50051188942](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50051188942)）と実PR（[#1](https://github.com/yosukeSugimura/quality-architecture-lab/pull/1)、検証用 #2）で検証済みです。ただし`main`には保護設定がなく、Gateが失敗したPRもGitHub上ではMergeできる状態です。PR-1（PRで実行するTrigger）も未Mergeです。

## Product と Architecture

```mermaid
flowchart LR
    Client[HTTP client] --> HTTP[HTTP adapter<br/>入力境界・応答変換]
    HTTP --> Auth[Authentication port<br/>authenticated / unauthenticated / unavailable]
    HTTP --> UC[Use case<br/>判定順・更新調整]
    UC --> Policy[Authorization policy<br/>純粋関数・default deny]
    UC --> Repo[Repository<br/>tenantId + resourceId で限定]
    Repo --> PG[(使い捨てPostgreSQL<br/>所有確認済み・非superuser)]
```

判定順は「認証 → ID形式 → membership → 組織内の存在 → 権限 → 入力 → 更新」です。他組織の資源について、存在を推測できる情報を返しません。commit結果が不明な場合は成功を返さず、自動再試行もしません。詳細: [Product Contract](docs/product-contract.md)（C-01〜C-09） / [Architecture](docs/architecture.md)

## Risk から Evidence までの対応

```mermaid
flowchart LR
    R[Risk R-01..R-09] --> C[Contract C-01..C-09<br/>G-01..G-03]
    C --> G[Guarantee ID<br/>S-01 U-01 I-01..I-05 U-02 I-06]
    G --> L[Test Layer<br/>Static / Unit / Integration]
    L --> M[Manifest<br/>Test Case ID 141]
    M --> J[CI Job 8]
    J --> E[Evidence<br/>run.json / TAP / exit / runtime]
    E --> Q[Quality Gate]
    Q --> MC[Merge Contract]
```

| Risk（抜粋） | Guarantee | 層 | 必須Case |
| --- | --- | --- | ---: |
| R-02 不正role/actionで許可 | S-01, U-01 | Static, Unit | 1 + 24 |
| R-01 主体の偽装・未認証処理 | I-01 | HTTP + port注入 | 9 |
| R-03 tenant条件漏れ・越境 | I-02, I-03 | HTTP + 実DB（独立SQLで全行before/after） | 7 + 9 |
| R-04 不正入力の永続化 | I-04 | HTTP + 実DB | 31 |
| R-05 DB失敗・結果不明を成功扱い | I-05 | port注入 + 実DBトランザクション失敗 | 6 |
| R-07 必須検証が未実行でもCI成功 | U-02, I-06 | Unit, Tooling integration | 18 + 28 |
| 検証環境への誤接続（ADR 0003） | Infrastructure Safety | 実DB（所有・識別・Cleanup） | 11 |
| R-09 UIの誤表示 | E-01 | E2E | Conditional（UI未導入のため対象外） |

Guarantee ID、Test Case ID、Job IDは別の概念として扱います。正本は [Risk analysis](docs/risk-analysis.md) と [Guarantee mapping](docs/guarantee-mapping.md) です。

## なぜこのTest Layer構成か

```mermaid
flowchart TB
    S[Static: typecheck<br/>role/action型の網羅] --> U[Unit: 全role×action分岐・Gate判定<br/>I/Oなし・高速]
    U --> I1[HTTP Integration: port注入<br/>認証・主体上書き・例外経路]
    U --> I2[Real DB Integration: 使い捨てPostgreSQL<br/>越境・副作用・トランザクション]
    I1 -.UIなし.-> E[E2E: 条件付き]
    I2 -.UIなし.-> E
```

- 認可の分岐はUnitで全件を確認します。IntegrationではHTTPと実DBまで正しく接続されているかを代表ケースで確認します。同じ分岐を上位層で全件繰り返しません（[ADR 0002](docs/decisions/0002-test-layer-selection.md)）。
- tenant条件漏れはMockでは検出できません。そのため実DBで検証し、期待値の読み出しにはRepositoryと独立したSQLを使います。
- E2Eは、独自の画面契約を持つUIを導入した場合にだけ追加します。現在はUIがないため追加していません。

## 安全な検証

[ADR 0003](docs/decisions/0003-execution-safety.md)：Deploy、Migration、共有DB、クラウド認証、secretsを検証経路に含めません。DBは実行ごとに起動する専用コンテナ（digest固定の `postgres:16.16`、loopbackの動的ポート、ランダムな資格情報、非superuser、所有label）だけを使います。接続した物理clientごとにDB名・role・所有IDを照合し、一致しなければ書き込みません。削除するのは所有を確認したコンテナだけです。実行前後で、lab labelの付いたコンテナとDocker volumeのinventoryが一致することも確認します。共有Docker daemonでは実DB系を実行しません。

## CI と Quality Gate

```mermaid
flowchart LR
    ST[static<br/>typecheck 1回] --> PU[product-unit 24]
    ST --> HP[http-port 15]
    ST --> RD[real-db 42]
    ST --> DF[db-failure 2]
    ST --> SA[safety 11 + audit]
    ST --> GU[gate-unit 18]
    ST --> GI[gate-integration 28]
    PU & HP & RD & DF & SA & GU & GI --> QG{{quality-gate<br/>if: always}}
    ST --> QG
```

各Jobは、隔離されたGitHub-hosted runner、固定Node 22.24.0、`npm ci --ignore-scripts`、`contents: read`、SHA固定Actionで実行し、`evidence-<job>-<run>-<attempt>` を出力します。最終Gateは、Gate自身が出す成功の申告を信用しません。代わりに次を独立に照合します（[ci.ts](verification/gate/ci.ts)、[collector.ts](verification/gate/collector.ts)、[decision.ts](verification/gate/decision.ts)）。

```mermaid
flowchart TD
    A[8 Jobの needs.result] -->|success以外 / 欠落 / 余分| F[FAIL]
    B[当該run・attemptのArtifact集合] -->|欠落 / 余分 / 旧attempt / download失敗| F
    C[run.json: commit・run・attempt・job・Node] -->|不一致| F
    D[manifest・lockfileのbytes / exit / static] -->|不一致・非0| F
    T[TAP: plan・番号・親Suite・集計<br/>skip・todo・bailout・重複・想定外] -->|不正| F
    R[DB runtime・Cleanup・物理置換の診断] -->|欠落| F
    A & B & C & D & T & R -->|全一致| P[G-01 decide: Scopeごとに期待Case = 観測Case pass<br/>8 Scope計141] --> OK[PASS]
    F --> X[固定コードのみの gate.json / summary.md<br/>非0終了]
```

GitHubは、条件によってskipされたJobをRequired Check上「Success」として扱います。また `always()` のJobはrunがcancelされても実行されます。このため `quality-gate` Jobには条件を付けず、最終stepで評価結果を強制します。skipやcancelが成功として報告されることはありません。

## Merge Contract（Gateは実PRで検証済み・Rulesetは未適用）

```mermaid
flowchart LR
    PR[PR revision] --> QG[quality-gate<br/>GitHub Actions app] --> RS{Ruleset: main<br/>required check・strict<br/>bypassなし}
    RS -->|success かつ 最新revision| M[Merge可]
    RS -->|failure / cancelled / pending / 未報告| B[Merge不可]
```

設計、適用手順、復旧方法、実GitHub上での検証計画は [Phase 4 D](docs/phase4-d.md) にまとめています。適用と実測が完了するまでは「保証済み」と記載しません。

## 再現方法

```sh
# Node 22.24.0（.node-version）
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run test:unit                 # U-01 24
npm run test:integration:port     # I-01/I-03/I-05 15
npm run test:unit:gate            # U-02 18
npm run test:integration:gate     # I-06 28
# 専用の静かなDocker daemonでのみ実行する
npm run test:integration:db       # 42
npm run test:integration:db-failure  # 2
node --experimental-strip-types --test --test-reporter=tap verification/safety.test.mjs  # 11
```

前提と安全条件は [Local run](docs/local-run.md) を参照してください。CIでの統合実行は [Quality Gate workflow](.github/workflows/quality-gate.yml)（現在は手動実行のみ）です。

## Evidenceの見方

各milestoneの文書に、tested commit、Run/Job ID、Artifact ID、ZIPとTAPのSHA-256、manifestのGit blob、件数、制約を記録しています。GitHubのArtifactは7日で失効するため、判断の根拠はRepository内の記録として残します。ZIPやRaw logはcommitしません。歴史的なEvidenceは、それぞれのtested commitに対するものです。

## 資料

[Product Contract](docs/product-contract.md) · [Architecture](docs/architecture.md) · [Risk analysis](docs/risk-analysis.md) · [Guarantee mapping](docs/guarantee-mapping.md) · [Test strategy](docs/test-strategy.md) · [Roadmap](docs/roadmap.md) · [Local run](docs/local-run.md) · ADR [0001](docs/decisions/0001-project-scope.md) [0002](docs/decisions/0002-test-layer-selection.md) [0003](docs/decisions/0003-execution-safety.md) [0004](docs/decisions/0004-minimal-implementation.md) · Phase 3 [plan](docs/phase3-plan.md) / [M3](docs/phase3-m3.md) · Phase 4 [plan](docs/phase4-plan.md) / [A](docs/phase4-a.md) / [B](docs/phase4-b.md) / [C](docs/phase4-c.md) / [D](docs/phase4-d.md)

## 対象外

本番認証、同時権限変更、commit結果不明時の結果確定、強制終了やDocker daemon障害時の回収、負荷・可用性、UI。悪意あるPRがWorkflow・Manifest・Gateを改ざんすることへの完全な真正性保証もScope外です（Reviewで担保します）。詳細は [Contract](docs/product-contract.md) と [Phase 4 plan](docs/phase4-plan.md) を参照してください。

[Portfolio](https://yosukesugimura.github.io/portfolio/)
