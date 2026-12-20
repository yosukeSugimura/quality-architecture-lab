# Phase 5 — Human-Centered Quality Observability

Status: 実装・検証済み（2026-12-20）。Contractは [Reporting contract](reporting-contract.md)。PR [#5](https://github.com/yosukeSugimura/quality-architecture-lab/pull/5)。

## 目的

Phase 1〜4で、Risk から Merge Enforcement までを実装し、検証した。Phase 5では、その実行結果を人間が正しく理解し、判断し、調査を始められる形にする。テスト結果を見栄えよく並べることは目的にしない。

既存のQuality Gateを正本とする。Reportingは合否を再判定せず、保証条件も緩めない。Merge条件も変えない。追加する必須検証は、Phase 5が持ち込んだ新しいContract（G-04）のテストだけにする。

## 調査で確認したこと

| 項目 | 確認結果 | Phase 5への影響 |
| --- | --- | --- |
| collector の短絡評価 | Jobが success でなければ、ArtifactもTAPも読まずに `JOB_NOT_SUCCESS` を返す | 失敗したJobのCase結果はGateから取れない。Reportingは別の経路（診断観測）で読む。その結果は未検証として扱う |
| gate.json | `context`・`pass`・`issues`（固定コード・Job名・既知ID）・`omitted`（100件超過分）だけを含む | Evidence状態は「診断がないScope = collectorが検証済み」から導出できる。省略やJobのない診断があれば導出しない |
| Gate の出力経路 | `cli.ts` が summary.md を書き、workflowがそれをStep Summaryへ出す | Step Summaryの改善は、Gateの出力（gate-decision Artifact）を変えずに、Report側のsummaryを使う形にする |
| Artifactの保持 | 7日。Phase 4の成功・失敗Runの Artifact は 2026-12-24 に失効する | 失効前にダウンロードし、Sanitized Snapshotとして残した |
| Phase 4 の実際の失敗Run | テスト失敗（50056986746）、Static失敗と後続skip（50057290228）、Artifact欠落（50057512932）。cancel（50059315499 Attempt 1）のArtifactは一覧になかった | 3件を失敗例として再構成した。cancel の例は取得できないため使わない |
| PR Runの Identity Commit | `GITHUB_SHA` はPRのmerge commit。Run APIにはhead SHAしかない | Snapshotでは run.json のcommitを使い、その親に head SHA が含まれることを git で確認する |
| 権限 | workflow は `contents: read` だけ | CIでは Jobs API・Merge状態を取得しない。Job所要時間とJobログへのリンクはSnapshotだけに表示する |
| 過去の Test Summary CLI（[Qiita](https://qiita.com/y0us91/items/e95b4a11eee9dd7135a5)） | Runnerの差分をParserに閉じ込め、正規化モデルとFormatterを分ける。`<details>` で失敗を折りたたむ | 同じ分離（観測 → モデル → Formatter）を採用した。そのうえで、成功・失敗の件数ではなく、Gate判定・Evidence・Guaranteeの状態を区別して扱うように発展させた |

## 実装

| Milestone | 実装 | ファイル |
| --- | --- | --- |
| 5A Structured Evidence Model | `QualityReport` schemaVersion 1。6つの状態を独立に保持 | [model.ts](../verification/report/model.ts), [evidence.ts](../verification/report/evidence.ts), [tap-observation.ts](../verification/report/tap-observation.ts) |
| 5B Summary & Aggregation | 全体・Scope・Test Layer別の集計。PlanとManifestから導出 | [build.ts](../verification/report/build.ts)、Planは [plan.ts](../verification/gate/plan.ts)（Gateと共有） |
| 5C Step Summary | PASSは要約、FAILは最初に確認することと観測された経過を先に出す。正常なScopeは折りたたむ。生成に失敗したらGateのsummaryを出す | [markdown.ts](../verification/report/markdown.ts), [quality-gate.yml](../.github/workflows/quality-gate.yml) |
| 5D HTML Dashboard | 単一ファイル・外部通信なし・CSP。Overview、Distribution、Scope / Test Case Explorer | [html.ts](../verification/report/html.ts) |
| 5E Traceability | 設計資料の表から Risk / Contract / Guarantee を読み、Guarantee Matrixと影響範囲を出す | [traceability.ts](../verification/report/traceability.ts) |
| 5F Failure Explorer | Gateのコード → Failure Class・調査開始地点。上流の問題から順に並べ、因果はEvidenceから言える場合だけ示す | [failure-classes.ts](../verification/report/failure-classes.ts) |
| 5G Historical Analysis | 当時のPlanに紐付けたRun履歴、Failure Class、Artifact欠落、再実行、必須件数の変化、Scope別時間、Flaky候補 | [history.ts](../verification/report/history.ts), [snapshot.ts](../verification/report/snapshot.ts) |

Gate側の変更は、Planの組み立て（`buildScopes`）を [plan.ts](../verification/gate/plan.ts) に移したことだけ（commit `1d76186`）。判定の条件は変えていない。移した時点で、既存の8 Scope / 3 Manifestの条件のまま U-02 18/18、I-06 28/28（実際の ci.ts を使う I06-27/28 を含む）が成功した。そのあと、Reportingの2 Scopeを追加した。

## 新規Contractと必須検証

[Risk analysis](risk-analysis.md) に R-10、[Test strategy](test-strategy.md) に G-04、[Guarantee mapping](guarantee-mapping.md) に U-03 / I-07 を追加した。既存の行は変えていない。

| Scope | Layer | Guarantee | 必須 | 守ること |
| --- | --- | --- | ---: | --- |
| report-unit | Unit | U-03 | 16 | Gate判定の写し方、Evidence状態、診断観測を数えないこと、Guarantee状態、重複防止、Test Layer、Failure分類、因果、TAP観測、Escape、Traceability、履歴、Job状態 |
| report-integration | Integration | I-07 | 10 | 実際の ci.ts prepare → ci.ts gate → report/cli.ts。正常・Job失敗・Static失敗とskip・Artifact欠落・旧Attempt・判定未生成・書き込み失敗・副作用なし・実際のPlanと資料の整合・秘密値の非出力 |

必須項目は 141 → 167（10 Scope）。既存の141項目と8 Scopeは変えていない。

Reportingのテストを必須にした理由: 誤った表示（不完全なEvidenceを成功と表示する、未確認と失敗を混同する等）は、人間の判断と調査を誤らせる（R-10）。これは G-03（診断）と同じ種類のRiskであり、G-03 も必須検証（I-06）で守っている。Report生成そのものは、Merge条件にしない。生成が壊れても、Gateの判定とMergeの可否は変わらない。

### Test Layerの選び方

- 判定の意味（状態の決め方・数え方・分類）は、I/Oのない純粋関数として U-03 で1分類につき1件ずつ固定する。
- 実際のGateとの境界（gate.json の形式、Artifactのディレクトリ、CLIの終了コード、Gateへの副作用がないこと）は、合成Evidenceと実際の ci.ts / cli.ts をサブプロセスで動かす I-07 で確認する。U-03 と同じ判定の組み合わせは繰り返さない。
- Gateの判定そのもの（U-02 / I-06）は繰り返さない。
- ブラウザでしか確認できない振る舞いは、必須Gateに含めないBrowser Checkで確認する（理由は [Reporting contract](reporting-contract.md#e-01-とブラウザ検証)）。E-01 は Product UI の保証なので Conditional のまま。

### Mutation check（ローカル）

U-03 / I-07 が保証対象を本当に検出できるかを確認するため、実装に1か所ずつ欠陥を入れてテストを実行した（ファイルは毎回元に戻した）。

| 入れた欠陥 | 失敗したCase |
| --- | --- |
| gate.json が得られないときにEvidenceをValidにする | U03-04, I07-06 |
| gate.json の Commit / Run / Attempt 照合を外す | U03-04 |
| 診断観測の Passed を保証確認済みに数える | U03-05, I07-02 |
| 省略された診断（omitted）を無視する | U03-03 |
| MarkdownのEscapeを外す | U03-12, I07-01 |
| HTMLのEscapeを外す | U03-13 |
| run.json の Attempt 照合を外す | I07-05 |
| Artifact欠落（Missing）と未検証を区別しない | I07-04 |
| workflowの依存を確認せずに因果を出す | U03-10 |
| 異なるCommit間でFlakyを判定する | U03-15 |
| 条件付き保証を未検証として扱う | U03-06, I07-09 |
| 親Suiteを必須Caseとして数える | U03-11 |
| JSONから読み直したReportで最初の問題を重複表示する（UI Reviewで見つけた不具合） | U03-10 |

## 検証結果

### ローカル（Node v22.24.0）

`npm run typecheck` exit 0。product unit 24/24、HTTP port 15/15、gate unit 18/18、gate integration 28/28、report unit 16/16、report integration 10/10。fail / cancelled / skipped / todo はすべて 0。`npm audit` 0件。actionlint はすべてのworkflowで問題なし。実DB系（real-db 42、db-failure 2、safety 11）は、共有のDocker daemonで実行しないという条件（ADR 0003）に従い、GitHub-hosted runnerだけで実行した。

### CI — Run [50619542511](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50619542511)（PR #5、Attempt 1）

Identity は merge commit `38df51b`（親は main `933e521` と PR head `7cef61c`）。10の検証Jobと quality-gate がすべて success。quality-gate Jobでは Build quality report、Retain quality report、Enforce gate outcome もすべて success だった。

| Scope | Job | 必須 / 確認 |
| --- | --- | --- |
| static | success | 1 / 1 |
| product-unit | success | 24 / 24 |
| http-port | success | 15 / 15 |
| real-db | success | 42 / 42 |
| db-failure | success | 2 / 2 |
| safety | success | 11 / 11 |
| gate-unit | success | 18 / 18 |
| gate-integration | success | 28 / 28 |
| report-unit | success | 16 / 16 |
| report-integration | success | 10 / 10 |
| **合計** | | **167 / 167** |

Gate・Reportingのコードとは別のPythonスクリプトで、次を確認した。

- この Run / Attempt のArtifactがちょうど12件あり、ZIPのSHA-256はGitHubのdigestと一致する。
- 10 Scopeすべてで、run.json の識別情報（merge commit・Run・Attempt・Job・Node v22.24.0）が一致する。
- Manifestは tested commit とbytes単位で一致する。exitはすべて0。TAPでManifestのTest名がすべて成功している（not ok・SKIP・TODOなし）。独立に数えて167 / 167。
- quality-report.json は PASS、167 / 167、10 / 10 Valid。Scope別の件数とCase IDの集合は、独立に数えた結果と一致する。summary.md と dashboard.html も同じ件数を表示している。
- ダウンロードしたArtifactを使い、tested commitの ci.ts gate と report/cli.ts をローカルで再実行した（needs は Jobs API から取得）。gate.json・summary.md・quality-report.json・Reportの summary.md・dashboard.html が、CIの出力と **byte単位で一致** した。

記録: [evidence/phase5/ci-run-50619542511.json](evidence/phase5/ci-run-50619542511.json)

### 失敗時の表示とReport生成失敗（実GitHub、検証用PR）

Phase 4 Dと同じ方法で、Mergeしない検証用PR [#6](https://github.com/yosukeSugimura/quality-architecture-lab/pull/6) を使って確認した。確認後にCloseし、branchを削除した。Productコードと判定条件は変えていない。

| 確認したこと | Run | 変更 | 観測結果 |
| --- | --- | --- | --- |
| Gate FAIL時のReport | [50620038478](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50620038478) | U01-02 の期待値を意図的に誤らせる | product-unit failure、他の9 Job success。Evaluate failure → Build quality report success → Publish（ログ: `Publishing quality report summary`）→ Retain gate decision / Retain quality report success → Enforce failure、quality-gate **failure**。Step Summary（Reportの summary.md）の先頭は `❌ Quality Gate: FAIL`、最初に確認すること `JOB_NOT_SUCCESS` で、対象Scopeは `product-unit`（Failure）、失敗を観測したCaseは `U01-02`（診断観測・未検証）。143 / 167、Evidence 9 / 10 Valid、U-01 Violation Observed |
| Report生成の失敗がGateに影響しない | [50620203122](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50620203122) | Build quality report の中で意図的に `exit 1`（c1は戻した） | 10 Job success。gate.json は PASS（issuesなし）。Build quality report は exit code 1（`continue-on-error` のため、APIのstep conclusionは success と表示される）。Publish はログ `Quality report was not generated; publishing the gate summary` のとおりGateの summary.md を出した。Retain quality report は skipped で、quality-report Artifact は作られていない。Retain gate decision success → Enforce success、quality-gate **success** |

この2つのRunで、次の2点を実際のGitHub上で確認した。Reportingは失敗時にも判定を変えずに調査の起点を示すこと。Reportingが壊れてもGateの判定とMergeの条件は変わらないこと。

### Dashboard（実ブラウザ）

[browser-check.ts](../verification/report/browser-check.ts) で、Snapshotから描画した4つのDashboard（PASS、テスト失敗、Static失敗とskip、Artifact欠落）を、ローカルのGoogle Chrome（headless、DevTools Protocol）で確認した。4ページ × 7項目 = 28項目すべて ok。

- Content-Security-Policy の下でスクリプトが動き、検索で該当行だけが表示される（例: `U01-01` → 1件）
- 状態「未確認」の絞り込みが、`data-verified=false` の行数と一致する
- 「問題のあるScopeだけ表示」が、問題のあるScopeの数と一致する
- 読み込み直後の最初のTabでSkip linkにフォーカスし、Enterで本文に移動する
- `<details>` の summary をEnterで開閉できる
- スクリプトエラー・CSP違反がない
- 幅390pxでページ全体が横にはみ出さない（表は枠内でスクロールする）

スクリーンショット（Light / Dark、Desktop / Mobile）: [evidence/phase5/screenshots/](evidence/phase5/screenshots/)

### UI Reviewで直したこと

スクリーンショットを見て、人間の判断順序に沿っているかを確認し、次を直した。

| 見つけたこと | 修正 |
| --- | --- |
| PASSで Guarantee が「9 / 10」と表示され、欠けがあるように読める（E-01 は対象外） | 分母を対象のGuaranteeだけにし、対象外は「対象外 E-01（Conditional）」と別に書く |
| Static失敗の「最初に確認すること」に、8 Scopeが同じ扱いで並ぶ | Scopeに Job状態を付け、Failure を先に並べる。失敗を観測したCaseを「診断観測（未検証）」として示す |
| skipされたJobのArtifact不在を、別の問題（REPORT_ARTIFACT_ABSENT）として出していた。履歴でも Evidence Transport として二重に数えていた | Artifactが期待されるのは実行されたJob（Success / Failure）だけとする。skipの結果は因果（観測された経過）で示す |
| JSONから読み直したSnapshotで、最初の問題が「ほかの問題」に重複して出る | オブジェクトの同一性ではなく、コードと出どころで比べる。U03-10 に回帰確認を追加した |
| モバイルで、長い説明とタイルのために判定の詳細が下に押し出される | 狭い画面では説明・ナビを小さくし、タイルを2列にする |
| 表の中のコードや日時が、途中で折り返される | 表の中では折り返さず、表の枠内でスクロールする |

## Historical Analysis（5G）

[evidence/phase5/index.json](evidence/phase5/index.json) に、取得できた10 Run（Phase 4の9 Run + Phase 5の1 Run）の履歴を残した。各Runは、当時のCommitとPlanで再構成している（Phase 4: 8 Scope / 141件、Phase 5: 10 Scope / 167件）。

- Gate: PASS 7、FAIL 3。Failure Class: Job Execution 2 Run、Evidence Transport 1 Run。
- 実行済みJobのArtifactを観測できなかったRun: 1（50057512932、http-port）。
- 再実行: 50059315499（Attempt 2）。Attempt 1（cancel）のArtifactは一覧になかったため含めていない。
- 必須件数の変化: 141 → 167（Run 50619542511、Phase 5のPlan変更）。
- Flaky候補: **分析不能**。同じCommit・同じRuntimeで結果が観測されたRunが2つ以上ない。異なるCommit間の成功・失敗の違いは、根拠にしていない。

履歴を自動で集める仕組みは作っていない。作るには、Scheduled Workflow、書き込み権限（Artifactの読み取りに `actions: read`、保存先に `contents: write` か外部ストレージ）、保存先の管理が必要になる。いまのworkflowは `contents: read` だけで動いている。権限を広げる必要性は、別に判断する。

## Sanitized Snapshot

[evidence/phase5/](evidence/phase5/) に置いた run-*.json は、ダウンロード済みのArtifactとJobs APIの記録から [snapshot.ts](../verification/report/snapshot.ts) で再構成したもの。中身は、固定コード、Manifest上の既知のID / Test名、件数、時間、Commit / Run / Attemptだけ。Raw Log、TAP、ZIP、失敗メッセージは含めていない。認証情報・トークン・接続文字列が含まれていないことは、文字列検索で確認した。公開する失敗例は、すべて Phase 4 D の検証用PRで意図的に起こしたもので、Productの障害ではない。

`render` は、Repositoryに残したSnapshotだけから実行できる。`build` と `history` はダウンロード済みのArtifactが必要なため、Artifactの保持期間（7日）内でなければ再実行できない。

## 残る制約

- Reportは、gate.json の「Jobに紐付く診断がないScopeは検証済み」という性質に依存する。Gateの出力形式が変わると I-07 で検出する。
- 診断観測は、Gateが検証していないTAPを読む。表示は参考情報であり、失敗原因（Product・Test・基盤のどれか）は判定しない。
- CIのReportには、Job所要時間とJobログへのリンクがない（`needs` に含まれず、取得には権限の拡大が必要）。
- Merge可否は取得しない。PASSでも「Quality Gate条件を満たした」までしか書かない。
- Browser Checkはローカルのツールで、必須Gateには含まない。Chromeの更新で結果が変わる可能性がある。
- Flaky分析に使えるデータがない（上記）。
- Phase 4と同じく、PRがworkflow・Manifest・Gate・Reportingを書き換えることへの真正性保証はない（Reviewで担保する）。
