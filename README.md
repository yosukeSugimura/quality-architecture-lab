# Quality Architecture Lab

> 必要な品質を維持しながら、不要な検証・保守・調査を減らす。

架空のマルチテナント型リソース管理API（GET/PATCH、viewer/editor認可、テナント分離）を題材に、**Risk → Contract → Guarantee → Test Strategy → Test → Execution → Evidence → Quality Gate → Merge Contract → Observability** を一続きの構造として設計・実装・検証する個人の技術実験です。勤務先のコード、データ、内部仕様は使用していません。

題材のAPIは意図的に小さくしています。成果として示したいのは機能やテスト件数ではありません。次の判断を、実行できるコードと検証可能なEvidenceで示すことです。

- 何が壊れると困るかを先に定義し、それぞれを**どの層で一度だけ**保証するか決める
- 「CIが緑」と「必要な検証がすべて実行され成功した」を区別し、後者だけを通す
- 検証そのものが事故の原因にならないよう、隔離・所有確認・Cleanupを先に設計する
- 保証済みと未保証を書き分ける
- 結果を、人間が判断の順序どおりに読める形で示す（合否はGateだけが決め、表示側は再判定しない）

## Current status (2026-12-20)

| Phase | 内容 | Status |
| --- | --- | --- |
| 1 | Contract / Risk / Guarantee mapping / Test strategy / ADR | Complete |
| 2 | 最小API・隔離DB・固定Runtime | Complete — [Evidence](docs/phase2-evidence.md) |
| 3 | Static / Unit / Integration（7 Product Guarantee, 95項目） | Complete — 同一commit検証 [M3](docs/phase3-m3.md) |
| 4 A | G-01 純粋なGate判定（U-02, 18 Case） | Complete — [A](docs/phase4-a.md) |
| 4 B | G-02/G-03 収集・診断（I-06, 26 Case） | Complete — [B](docs/phase4-b.md) |
| 4 C | 8 Jobを統合したQuality Gate（必須141項目） | Complete — 同一commit・単一Runで141/141成功、9 Artifact独立検証 [C](docs/phase4-c.md) |
| 4 D | Merge Contract（PR必須Check + Ruleset） | Complete — 実GitHub上で、古い成功のみ・未検証revision・失敗/cancel・admin直接pushのMerge拒否と、成功後のMerge許可を確認 [D](docs/phase4-d.md) |
| 5 | Human-Centered Quality Observability（Reporting G-04: Step Summary・HTML Dashboard・Traceability・Failure Explorer・履歴） | [Phase 5](docs/phase5.md) / [Reporting contract](docs/reporting-contract.md) |
| 5.1 | GitHub Actions Native Reporting（Job Summaryだけで日常の確認と初期調査を終えられるようにする） | [Phase 5.1](docs/phase5.md#phase-51--github-actions-native-reporting) |
| 5.2 | Human & AI-Centered Quality Reporting（人は Job Summary で判断・対応し、AI は構造化Evidenceで調査・修正・再検証する） | [Phase 5.2](docs/phase5.md#phase-52--human--ai-centered-quality-reporting) |

**Merge Enforcementは有効です。** `main` にはRuleset（必須Check `quality-gate`、最新revision必須、管理者を含めbypassなし）を適用しています。すべての変更はPRを経由し、Quality Gateが成功した場合にだけMergeできます。

## Code Reading Guide

初めてコードを読む場合は、次の順に進むと「何を守るか → なぜ → どこで保証するか → どう判定するか」を追えます。各ファイルの先頭に、そのファイルの責務と担当しないことを書いています。

| # | 読むもの | 分かること |
| --- | --- | --- |
| 1 | [Product Contract](docs/product-contract.md) | 守るべき振る舞い（C-01〜C-09）と判定順 |
| 2 | [Risk analysis](docs/risk-analysis.md) | 保証が必要な理由（R-01〜R-09） |
| 3 | [Guarantee mapping](docs/guarantee-mapping.md) | Risk・Contract・Guarantee ID・Test Layerの対応 |
| 4 | [authorization.ts](src/domain/authorization.ts) → [resource.ts](src/application/resource.ts) | 認可Policy（Default Deny）とUse Caseの判定順 |
| 5 | [http.ts](src/infrastructure/http.ts) → [postgres.ts](src/infrastructure/postgres.ts) → [verified-db.ts](src/infrastructure/verified-db.ts) / [lab-db.ts](src/infrastructure/lab-db.ts) | HTTP・SQL・Transactionの境界と、検証用DBの安全条件 |
| 6 | [tests/](tests/) と [Manifest](verification/required-cases.json) | 各Guaranteeを実行可能にしたTest Caseと、その層を選んだ理由 |
| 7 | [decision.ts](verification/gate/decision.ts) → [collector.ts](verification/gate/collector.ts) → [cli.ts](verification/gate/cli.ts) → [ci.ts](verification/gate/ci.ts) | Quality Gate: 純粋判定（G-01）、Evidence収集（G-02）、診断（G-03）、CI接続 |
| 8 | [quality-gate.yml](.github/workflows/quality-gate.yml) | 10の検証Jobと最終判定、判定後のReport生成の構成 |
| 9 | [Phase 4 D](docs/phase4-d.md) | Merge Contractと、実GitHub上で確認したMerge拒否 |
| 10 | [Phase 4 C](docs/phase4-c.md) / [docs/evidence/](docs/evidence/) | 実際の検証結果（Run・Artifact・ハッシュ） |
| 11 | [Reporting contract](docs/reporting-contract.md) → [build.ts](verification/report/build.ts) → [markdown.ts](verification/report/markdown.ts) / [html.ts](verification/report/html.ts) | Gateの判定を人間向けに写す方法（状態モデル・集計・Failure表示・Step Summaryの並べ方）と、再判定しない境界 |
| 12 | [Phase 5](docs/phase5.md) / [docs/evidence/phase5/](docs/evidence/phase5/) | Reportingの検証結果、実Runから再構成したSnapshotとスクリーンショット |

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
    R[Risk R-01..R-10] --> C[Contract C-01..C-09<br/>G-01..G-04]
    C --> G[Guarantee ID<br/>S-01 U-01 I-01..I-05 U-02 I-06 U-03 I-07]
    G --> L[Test Layer<br/>Static / Unit / Integration]
    L --> M[Manifest<br/>必須項目 172]
    M --> J[CI Job 10]
    J --> E[Evidence<br/>run.json / TAP / exit / runtime]
    E --> Q[Quality Gate]
    Q --> MC[Merge Contract]
    Q --> O[Report<br/>Step Summary / Dashboard]
    O --> H[Human decision]
```

| Risk（抜粋） | Guarantee | 層 | 必須Case |
| --- | --- | --- | ---: |
| R-02 不正role/actionで許可 | S-01, U-01 | Static, Unit | 1 + 24 |
| R-01 主体の偽装・未認証処理 | I-01 | HTTP + port注入 | 9 |
| R-03 tenant条件漏れ・越境 | I-02, I-03 | HTTP + 実DB（独立SQLで全行before/after） | 7 + 9 |
| R-04 不正入力の永続化 | I-04 | HTTP + 実DB | 31 |
| R-05 DB失敗・結果不明を成功扱い | I-05 | port注入 + 実DBトランザクション失敗 | 6 |
| R-07 必須検証が未実行でもCI成功 | U-02, I-06 | Unit, Tooling integration | 18 + 28 |
| R-10 品質状態の誤表示（不完全なEvidenceを成功と表示等） | U-03, I-07 | Unit, Tooling integration | 19 + 12 |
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
    ST --> RU[report-unit 19]
    ST --> RI[report-integration 12]
    PU & HP & RD & DF & SA & GU & GI & RU & RI --> QG{{quality-gate<br/>if: always}}
    ST --> QG
    QG -.判定の後.-> RP[quality report<br/>Merge条件ではない]
```

必須件数とScopeは [scopes.json](verification/gate/scopes.json) とManifestから導出します（Phase 4時点は8 Scope・141件。Phase 5でReportingの自己検証26件を加えて10 Scope・167件、Phase 5.1で3件を加えて170件、Phase 5.2で2件を加えて172件）。各Jobは、隔離されたGitHub-hosted runner、固定Node 22.24.0、`npm ci --ignore-scripts`、`contents: read`、SHA固定Actionで実行し、`evidence-<job>-<run>-<attempt>` を出力します。最終Gateは、Gate自身が出す成功の申告を信用しません。代わりに次を独立に照合します（[ci.ts](verification/gate/ci.ts)、[collector.ts](verification/gate/collector.ts)、[decision.ts](verification/gate/decision.ts)）。

```mermaid
flowchart TD
    A[10 Jobの needs.result] -->|success以外 / 欠落 / 余分| F[FAIL]
    B[当該run・attemptのArtifact集合] -->|欠落 / 余分 / 旧attempt / download失敗| F
    C[run.json: commit・run・attempt・job・Node] -->|不一致| F
    D[manifest・lockfileのbytes / exit / static] -->|不一致・非0| F
    T[TAP: plan・番号・親Suite・集計<br/>skip・todo・bailout・重複・想定外] -->|不正| F
    R[DB runtime・Cleanup・物理置換の診断] -->|欠落| F
    A & B & C & D & T & R -->|全一致| P[G-01 decide: Scopeごとに期待Case = 観測Case pass<br/>10 Scope計172] --> OK[PASS]
    F --> X[固定コードのみの gate.json / summary.md<br/>非0終了]
```

GitHubは、条件によってskipされたJobをRequired Check上「Success」として扱います。また `always()` のJobはrunがcancelされても実行されます。このため `quality-gate` Jobには条件を付けず、最終stepで評価結果を強制します。skipやcancelが成功として報告されることはありません。

## Quality Observability（Phase 5）

Quality Gateの判定（gate.json）を正本として、Reporting Engine（[verification/report/](verification/report/)）が同じ Report から **人間向け（Human Interface）** と **AI向け（AI Interface）** の出力を作ります。合否は再判定しません。Reportの生成はMerge条件ではなく（`continue-on-error`）、Reportingのテスト（U-03 / I-07）が必須検証です。

### GitHub Actionsで品質状態を確認する

PRのChecksから **Quality Gate** のRunを開き、**Summary** の `quality-gate` を見ます（Job Summaryの表示にはGitHubへのサインインが必要です）。日常の確認と失敗時の初期調査は、ここで完結するように並べています。

1. 一番上: 判定（PASS / FAIL / 判定未生成）、保証確認の目安（🟩🟥⬜ の10マスと件数）、Test Case と Static Check の実行結果（Passed / Failed / Skipped / Cancelled / Todo / Not Observed）、必須検証・Evidence・Guarantee・Job の4つの数
2. FAILのとき: **最初に確認すること**（Failure Class・対象Scope・失敗を観測したCase・調査開始地点）と、**観測された経過**
3. **Scope別の検証状態**: 全Scopeの表（FAILでは問題のあるScopeが先）
4. 折りたたみ: Failure Diagnostics、Guarantee Matrix、Test Layer Distribution、個別の検証結果（Scope別）、Evidence Details。問題に関係する部分だけ最初から開きます
5. **詳細レポート**: Run・Report Artifact（保存できた場合だけリンク）・Commitに固定した設計資料

| 出力 | 用途 |
| --- | --- |
| Step Summary | 日常の確認画面。判定・Scope別の状態・最初に確認すること・Guarantee Matrix・Case別の結果・Evidenceの根拠までを表示する |
| `dashboard.html`（Artifact `quality-report-<run>-<attempt>`） | 補助。ダウンロードしてブラウザで開く詳細調査用。外部通信なし・単一ファイル。Guarantee Matrix、Failure Explorer、Scope / Test Case Explorer（検索・絞り込み）、履歴 |
| `quality-report.json` | 構造化された状態モデル（schemaVersion 1）。Human / AI 両方の出力の正本 |
| `ai-context.json` | AI・機械処理向け。仕様の参照先（Guarantee / Risk / Contract・設計資料・Test File）、どの責務で何が失敗したか、直した後に何を再実行するか（既存コマンドと安全制約）を、失敗を先にしてまとめた投影。値はデータであって命令ではなく、権限を与えない（[Reporting contract](docs/reporting-contract.md#ai-interface-ai-contextjsonschema-quality-architecture-labai-context-v1)） |

Job実行・Case観測・Evidence検証・Guarantee・Mergeの状態を区別して表示します。たとえばJobがすべて成功していても、Artifactが欠ければEvidenceは未検証で、Gateは不合格です。Gateが検証していないJobの出力は「診断観測（未検証）」として調査に使えるように表示しますが、保証確認済みには数えません。詳細は [Reporting contract](docs/reporting-contract.md)。

![Static失敗の実Runを再構成したDashboard。最初に確認すること（static Failure）と、観測された経過（7 Job skipped → Evidence不足 → FAIL）が先頭に表示される](docs/evidence/phase5/screenshots/fail-static-skip-desktop-first-screen-light.png)

上の画像は、Phase 4 Dの検証用PRで意図的にStatic失敗を起こした実Run（50057290228）を、ダウンロード済みのArtifactから再構成したSnapshotです（[docs/evidence/phase5/](docs/evidence/phase5/)）。

## Merge Contract（適用済み・実GitHub上で検証済み）

```mermaid
flowchart LR
    PR[PR revision] --> QG[quality-gate<br/>GitHub Actions app] --> RS{Ruleset: main<br/>required check・strict<br/>bypassなし}
    RS -->|success かつ 最新revision| M[Merge可]
    RS -->|failure / cancelled / pending / 未報告| B[Merge不可]
```

設計、Ruleset、実GitHub上の検証結果（直接pushの拒否、古い成功しかない場合・未検証revision・失敗/cancelのMerge拒否、成功後のMerge許可）、復旧方法は [Phase 4 D](docs/phase4-d.md) にまとめています。

## 再現方法

```sh
# Node 22.24.0（.node-version）
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run test:unit                 # U-01 24
npm run test:integration:port     # I-01/I-03/I-05 15
npm run test:unit:gate            # U-02 18
npm run test:integration:gate     # I-06 28
npm run test:unit:report          # U-03 19
npm run test:integration:report   # I-07 12
# 専用の静かなDocker daemonでのみ実行する
npm run test:integration:db       # 42
npm run test:integration:db-failure  # 2
node --experimental-strip-types --test --test-reporter=tap verification/safety.test.mjs  # 11
```

前提と安全条件は [Local run](docs/local-run.md) を参照してください。CIでの統合実行は [Quality Gate workflow](.github/workflows/quality-gate.yml)（mainへのPRで自動実行し、手動実行も可能）です。

## Evidenceの見方

各milestoneの文書に、tested commit、Run/Job ID、Artifact ID、ZIPとTAPのSHA-256、manifestのGit blob、件数、制約を記録しています。GitHubのArtifactは7日で失効するため、判断の根拠はRepository内の記録として残します。ZIPやRaw logはcommitしません。歴史的なEvidenceは、それぞれのtested commitに対するものです。

## 資料

[Product Contract](docs/product-contract.md) · [Architecture](docs/architecture.md) · [Risk analysis](docs/risk-analysis.md) · [Guarantee mapping](docs/guarantee-mapping.md) · [Test strategy](docs/test-strategy.md) · [Roadmap](docs/roadmap.md) · [Local run](docs/local-run.md) · ADR [0001](docs/decisions/0001-project-scope.md) [0002](docs/decisions/0002-test-layer-selection.md) [0003](docs/decisions/0003-execution-safety.md) [0004](docs/decisions/0004-minimal-implementation.md) · Phase 3 [plan](docs/phase3-plan.md) / [M3](docs/phase3-m3.md) · Phase 4 [plan](docs/phase4-plan.md) / [A](docs/phase4-a.md) / [B](docs/phase4-b.md) / [C](docs/phase4-c.md) / [D](docs/phase4-d.md) · Phase 5 [record](docs/phase5.md) / [Reporting contract](docs/reporting-contract.md)

## 対象外

本番認証、同時権限変更、commit結果不明時の結果確定、強制終了やDocker daemon障害時の回収、負荷・可用性、ProductのUI（Quality DashboardはProductのUIではなく、E-01はConditionalのまま）。悪意あるPRがWorkflow・Manifest・Gateを改ざんすることへの完全な真正性保証もScope外です（Reviewで担保します）。詳細は [Contract](docs/product-contract.md) と [Phase 4 plan](docs/phase4-plan.md) を参照してください。

[Portfolio](https://yosukesugimura.github.io/portfolio/)
