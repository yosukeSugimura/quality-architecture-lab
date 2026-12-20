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

---

# Phase 5.1 — GitHub Actions Native Reporting

Status: 完了（2026-12-20）。PR [#7](https://github.com/yosukeSugimura/quality-architecture-lab/pull/7) を検証済みhead `5452709` に固定して `c6d505d` としてMerge（[最終Evidence](#最終headとmerge)）。Contractは [Reporting contract — Step Summary](reporting-contract.md#step-summaryphase-51)。

## 目的

GitHub Actions の Run を開くだけで、品質状態を理解し、失敗時の調査を始められるようにする。HTML Dashboard のダウンロードは、詳細な検索・絞り込みが必要なときだけにする。Reporting Engine は作り直さず、Formatter（[markdown.ts](../verification/report/markdown.ts)）と閲覧の導線を変えた。合否・集計・Guarantee状態・Failure分類・因果は、これまでどおり build.ts の `QualityReport` から取る。

## 調査で分かったこと

| 項目 | 確認結果 | 対応 |
| --- | --- | --- |
| Job Summary の仕様（GitHub公式資料） | GFM。1 step あたり 1MiB まで（超えるとSummaryのuploadが失敗し、注釈が付く。step・Jobの結果は変わらない）。1 Job に表示される step summary は20まで。`<details>` / `<summary>`（`open` 属性）で折りたたみ | 予算 900KiB と、超えた場合の段階的な省略を実装 |
| 匿名での閲覧 | 公開Repositoryでも、サインインしていない閲覧者には Job Summary が表示されなかった（Runページ自体は HTTP 200 で表示。スクロールしても読み込まれない） | 実際のGitHub UIのスクリーンショットはこの環境では取得できない。READMEにサインインが必要なことを記載 |
| Phase 5 の Summary の不具合 | コードスパンの中にMarkdownのバックスラッシュエスケープを入れていたため、`product\-unit` のように `\` がそのまま表示されていた。Phase 5 の実際の summary.md をGitHubのMarkdown APIで描画すると、23か所 | コードスパンでは escapeMarkdown を使わない。U03-12 に回帰確認を追加 |
| Artifactへのリンク | pinned の `upload-artifact`（`ea165f8`）は `artifact-url` を出力する（保存に失敗すると空）。summary.md は保存の前に作られるため、Phase 5 では保存前に「Artifactをダウンロードしてください」と書いていた | 保存stepの後の「Publish report location」stepで、保存できた場合だけリンクする。権限は増やさない |
| 既にあった機能 | Overview、最初に確認すること、観測された経過、問題のあるScope、確認できていないGuarantee、未確認Case（60件まで）、Merge文 | 再利用。並べ方と開閉を変えた |
| 足りなかった機能 | 全Scopeの表（合計行）、Test Layer別、Scope別のCase結果、判定の根拠（Gateが確認する項目）、Commitに固定した資料へのリンク、大きさの上限への対応 | 追加 |
| Phase 5 Nit 1 | Phase 4 のSnapshotに、当時のCommitになかった `docs/reporting-contract.md` へのリンクがあった。原因: リンク一覧を固定で作っていた | Commitに存在する資料だけにリンクする（I07-09） |
| Phase 5 Nit 2 | 正常系Snapshotの「Report生成」時刻がRun開始より前だった。原因: `snapshot.ts build` の引数に手入力した固定値（`2026-12-20T11:30:00Z`）を使っていた | 引数をやめ、Snapshotを実際に作成した時刻を入れる。表示名を「Snapshot作成」にした |

## Before / After

| | Phase 5（Before） | Phase 5.1（After） |
| --- | --- | --- |
| 先頭 | 判定・判断材料の表 | 判定と4つの数（必須検証・Evidence・Guarantee・Job）。FAILでは内訳を別に |
| Scope | PASSでは折りたたみ。FAILでは問題のあるScopeだけ表示 | 全Scopeの表を常に表示（合計行つき）。FAILでは問題のあるScopeが先で、Case観測とGate診断の列を追加 |
| Case | FAILで未確認のCaseを60件まで（1つの表） | Scopeごとに折りたたみ。失敗・cancelを観測したScopeだけ開き、失敗したCaseを先に、残りは閉じた入れ子 |
| Guarantee | PASSは折りたたみ、FAILは未確認だけの表 | 1つの Guarantee Matrix（確認できていないものが先、対象外は最後）。問題があれば開く |
| 根拠 | Commit・Run・Runtimeの1行 | Evidence Details（識別情報・Gate判定・Runtime・Scope別の Gateが確認する項目） |
| Artifact | 保存前に「ダウンロードしてください」と案内 | 保存できた場合だけ、当該RunのArtifactへリンク。できなければ「保存されていません」 |
| 表示の不具合 | コードスパンに `\` が見える（23か所） | 0か所（GitHubのMarkdown APIで描画して確認） |
| 折りたたみ要素 | 2 | PASS 14（開くのは0）。FAILは問題に関係するものだけ開く |

PASS の折りたたみを開かない場合、表示されるのは判定、4つの数、Scope表（10行と合計行）、5つの折りたたみ見出し、詳細レポートだけ。

## 新規Contractと必須検証

| Case | 守ること |
| --- | --- |
| U03-17 | PASS / FAIL / 判定未生成のそれぞれで、Sectionの順序と開閉が判断順序に従う。問題のあるScopeが先。最初の問題を重複して出さない。skipされたScopeは閉じたまま |
| U03-18 | 出力は必ず予算以内。予算を超えたら判定と件数を残して個別結果を減らし、省略した件数と完全なReportの場所を書く。個別結果を全部省いても超える場合は Minimal Summary、それも超える場合は固定の最小表示に切り詰める。長い値は切り詰める |
| I07-11 | 実際の artifact-notice CLI が、保存できた当該Repository・当該RunのArtifactにだけリンクし、保存できなかった場合は取得できるかのように書かない |

既存のCaseも更新した: U03-05（診断観測の成功に ✅ を付けない）、U03-10（JSONから読み直しても最初の問題を重複させない）、U03-12（コードスパンと `<summary>` のEscape、出力に現れるHTMLタグの範囲）、I07-01 / 02 / 03 / 06（新しい構造）、I07-09（Commitに存在しない資料へのリンクを作らない）。

必須項目は 167 → 170（report-unit 18、report-integration 11）。既存の167項目は変えていない（Manifestの差分は追加だけ）。

### Mutation check

| 入れた欠陥 | 失敗したCase |
| --- | --- |
| 問題のあるScopeをすべて開く | U03-17 |
| 大きさの予算を無視する | U03-18 |
| 別RunのArtifact URLにもリンクする | I07-11 |
| 保存に失敗してもArtifactがあると書く | I07-11 |
| Commitに存在しない資料にもリンクする | I07-09 |
| PASSでも Guarantee Matrix を開く | U03-17 |
| コードスパン内の縦棒を処理しない | U03-12 |
| 問題のあるScopeを先に並べない | U03-17 |
| コードスパンに escapeMarkdown を使う（Phase 5 の実装） | U03-12, U03-17 |
| 個別結果を全部省いても予算を超えるのに、そのまま返す（レビュー指摘前の実装） | U03-18 |
| Minimal Summary の大きさを確認しない | U03-18 |
| 最小表示を予算以内に切り詰めない | U03-18 |
| Minimal Summary の一覧（対象Scope・Case）に上限を設けない | U03-18 |
| Minimal Summary で省略を明示しない | U03-18 |

## 検証結果

### ローカル（Node v22.24.0）

typecheck exit 0。product unit 24/24、HTTP port 15/15、gate unit 18/18、gate integration 28/28、report unit 18/18、report integration 11/11（fail / cancelled / skipped / todo 0）。actionlint 問題なし。`npm audit` 0件。Lockfile と Runtime は変更なし。

### CI — Run [50627456891](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50627456891)（PR #7、Attempt 1）

Identity は merge commit `281811f`（親は main `34d9817` と PR head `d0e10c5`）。10の検証Jobと quality-gate がすべて success。quality-gate Jobでは Evaluate・Build quality report・Publish bounded summary・Retain gate decision・Retain quality report・Publish report location・Enforce gate outcome がすべて success。

- 12個の Artifact のSHA-256が GitHub の digest と一致した。
- 別のPythonスクリプトで、10 Scope の識別情報・Manifest・exit・TAPを照合した。独立に数えて **170 / 170**。quality-report.json（PASS、170 / 170、Scope別の件数、170個のCase ID）と一致した。
- ダウンロードしたArtifactで、tested commit の ci.ts gate と report/cli.ts をローカルで再実行した。gate.json・Gateの summary.md・quality-report.json・summary.md・dashboard.html が、CIの出力と byte単位で一致した。
- 「Publish report location」がJobログに出した1行は、当該RunのArtifact（`/actions/runs/50627456891/artifacts/17366199515`）へのリンクだった。

記録: [evidence/phase5/ci-run-50627456891.json](evidence/phase5/ci-run-50627456891.json)

### GitHubでの表示の確認

| 対象 | 確認方法 | 結果 |
| --- | --- | --- |
| PASS（Run 50627456891） | 実際の summary.md と、ログに出た追記の1行を、GitHub の Markdown API（GFM）で描画 | 表15・折りたたみ14（開いているのは0）・表として読めない行0・`\` の見え残り0・Artifactリンクあり |
| FAIL（検証用PR [#8](https://github.com/yosukeSugimura/quality-architecture-lab/pull/8)、Run [50627111447](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50627111447)） | U01-02 を意図的に失敗させ（Mergeせず Close・branch削除）、同じ方法で描画 | quality-gate failure。先頭は `❌ Quality Gate: FAIL`、最初に確認することは `JOB_NOT_SUCCESS`・`product-unit`（Failure）・`U01-02`。146 / 170。表17・折りたたみ16（開いているのは問題に関係する4）・`\` の見え残り0・Artifactリンクあり |
| Before（Phase 5、Run 50619542511） | 同じ方法で描画 | 表3・折りたたみ2・`\` の見え残り23（コードスパン） |
| Phase 4 の失敗Run 3件（Snapshot） | 同じ方法で描画 | Static失敗・Artifact欠落・テスト失敗のいずれも、表として読めない行0・`\` の見え残り0。開いている折りたたみは4・2・6 |

**実際のGitHub Actions画面での表示は、この環境からは確認できていない。** Job Summary はサインインしていない閲覧者には表示されず、この環境にはサインインしたブラウザがないため。上の結果は、GitHub自身のMarkdownレンダラー（Markdown API）による描画で確認したもの。Actions画面での最終確認は、PRの説明に書いた手順で行う。

スクリーンショット（GitHub Markdown API で描画し、GitHubの公開Markdown CSSで表示したもの。Actions画面そのものではない）:
[Before PASS](evidence/phase5/screenshots/phase5-1-before-pass-summary-desktop.png) ・ [After PASS desktop](evidence/phase5/screenshots/phase5-1-after-pass-summary-desktop.png) ・ [After PASS mobile](evidence/phase5/screenshots/phase5-1-after-pass-summary-mobile.png) ・ [After FAIL desktop](evidence/phase5/screenshots/phase5-1-after-fail-summary-desktop.png)

### Report生成失敗時の Fallback

workflow の Fallback（Report生成に失敗したら Gate の summary.md を表示し、Merge条件にしない）は変えていない。追加した「Publish report location」は Report の生成に成功した場合だけ動き、`continue-on-error` で、Enforce gate outcome の判定対象にも入れていない。Fallback の実GitHubでの確認は Phase 5 の検証用PR #6（Run 50620203122）で済んでいるため、同じ負の検証は繰り返していない。

### Snapshotの修正（Phase 5 Nit）

`docs/evidence/phase5/run-*.json` を、同じダウンロード済みArtifactから再生成した。フィールド単位の差分で、変わったのは次の3点だけであることを確認した。Phase 4 の3 Runから当時存在しなかった資料へのリンクを削除。`generatedAt` を手入力の固定値から実際の作成時刻に変更。`gateChecks` を追加。Gate判定・件数・状態・識別情報は変わっていない。変更の記録は [index.json](evidence/phase5/index.json) の `corrections` にあり、以前の版は `git show 34d9817:docs/evidence/phase5/<file>` で読める。ポートフォリオの Dashboard は、別のPR（yosukeSugimura/portfolio#2、未Merge）で同じ内容に更新する。

## レビュー指摘への対応（Summaryサイズ上限の最終保証）

レビューで、個別の検証結果をすべて省略しても予算を超える場合に、`renderMarkdown` が予算を超えたMarkdownを返す経路があると指摘された（Should fix）。Scope表・Guarantee Matrix・Diagnostics の大きさは Scope 数や Guarantee 数に比例するため、個別結果を省いても収まらないことがある。

- `renderMarkdown` の出力を必ず予算以内にした。縮退は「個別結果を減らす → Minimal Summary → 固定の最小表示（予算以内に切り詰め）」の順（[Reporting contract](reporting-contract.md#step-summaryphase-51)）。
- Minimal Summary には、判定、必須件数、最初に確認すること、省略の明示、詳細レポートへの参照を出す。値は `QualityReport` から取るだけで、判定や集計を作らない。
- U03-18 を強化した（Test Caseは追加していない）。2,500 Scope の FAIL Report で、通常の表示から個別結果を除いても 64KiB を超えることを前提として確認した。そのうえで次を確認する。
  - Minimal Summary が予算以内で、判定・件数・最初に確認すること・省略の明示・詳細レポートを含み、一覧が「ほか 90 件」に縮むこと
  - 400 / 60 バイトの予算では最小表示が予算以内で、判定が FAIL のまま（PASS にならない）であること
- 実際の検証用PR（Run 50627111447）の Report で Minimal Summary を作り、GitHub の Markdown API で描画した。見出し3つ（判定・最初に確認すること・詳細レポート）で、`\` の見え残りは0。
- Gate の判定、Report生成失敗時の Fallback、workflow、依存関係、権限は変えていない。

## 最終HeadとMerge

レビュー指摘への対応を含む最終Head `5452709` の Run [50628796939](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50628796939)（Attempt 1）で、次を確認した。上の「CI — Run 50627456891」は、レビュー指摘への対応より前のHead（`d0e10c5`）の記録。

- 10の検証Jobと quality-gate がすべて success。quality-gate Jobの全step（Build quality report・Publish report location・Enforce gate outcome を含む）が success。
- 12個の Artifact の digest が一致。Identity は merge commit `10761c3`（親は main `34d9817` と head `5452709`）。
- 別のPythonスクリプトで、独立に数えて **170 / 170**（report-unit 18、report-integration 11）。quality-report.json と一致。
- ローカル再実行で、Gate と Report の出力（gate.json・Gateの summary.md・quality-report.json・summary.md・dashboard.html）が byte単位で一致。

PR #7 はオーナーの承認後、検証済みHeadに固定してMergeした（`c6d505d`、2026-12-20T13:31:51Z）。Merge後の main は、親（`34d9817`・`5452709`）とtree（`41232b9`）が、CIが検証した merge commit `10761c3` と一致する。Ruleset 29805645 は active、bypassなしのまま。

ポートフォリオの Dashboard を直す PR（yosukeSugimura/portfolio#2）もオーナーの承認後にMergeした（`d9b5064`）。GitHub Pages のbuildは成功し、公開中の4ページが Repository のファイルと byte単位で一致することを確認した。Merge済みで、mainにないCommitが残っていない作業ブランチは、両Repositoryで削除した。

記録: [evidence/phase5/ci-run-50628796939.json](evidence/phase5/ci-run-50628796939.json)

## 残る制約

- Job Summary はサインインした閲覧者にしか表示されない（観測）。この環境からは実際のGitHub UIを撮影できないため、表示はGitHubのMarkdown APIによる描画で確認した。実際のActions画面での確認は、PRの説明に書いた手順で行う。
- CIのSummaryには、Job所要時間とJobログへの直接リンクがない（`needs` に含まれず、取得には権限の拡大が必要）。
- Artifactのリンクは、ダウンロードにGitHubへのサインインが必要（upload-artifact の仕様）。
- HTML Dashboard は変えていない（時刻の表示名だけ変更）。Actions上では描画されないため、ダウンロードして開く。

---

# Phase 5.2 — Human & AI-Centered Quality Reporting

Status: 実装・検証済み（2026-12-21）。Merge待ち。PR [#10](https://github.com/yosukeSugimura/quality-architecture-lab/pull/10)。Contract は [Reporting contract — Human / AI Interface](reporting-contract.md#human--ai-interfacephase-52)。

## 目的

Reporting を2つの利用者に合わせる。どちらも同じ Structured Evidence Model（`QualityReport`）を使い、合否を判定しない。

- **Human Interface**: GitHub Actions の Run を開くだけで、実行結果を見て判断し、対応を始められる。Artifact のダウンロードを日常の確認の前提にしない。
- **AI Interface**: Artifact を取得したAIが、仕様の参照先・どの責務で何が失敗したか・直した後に何を再実行するかを、自力でたどれる（[記事: AI駆動開発のテストは、直すまでが仕事](https://qiita.com/y0us91/items/0d99ee357db7382a43b9) の考え方）。

## 調査で分かったこと

| 項目 | Phase 5.1 の状態 | Phase 5.2 で変えたこと |
| --- | --- | --- |
| Overview | 保証確認の4つの数（必須検証・Evidence・Guarantee・Job）だけ。正常時は Test Case の実行結果が見えない | 保証確認の目安（10マス・件数・凡例）と、Test Case / Static Check の実行結果（Passed / Failed / Skipped / Cancelled / Todo / Not Observed）を先頭に表示 |
| 観測の集計 | `totals.observed` は Test Case と Static check を合わせた数 | `totals.testCaseObserved` / `staticCheckObserved` に分けた（build.ts。Formatter では数えない） |
| Scope表 | 必須・保証確認・Job・Evidence | 実行結果（記号と件数、Gate未検証なら「未検証」）と Test Runner 時間を追加 |
| 最初に確認すること | 失敗Case の ID | 失敗Case の Test名、観測できなかったCase、関係する Risk / Contract（「Contract違反の確定ではない」と明記）、Scope の Evidence 状態 |
| AI向け | quality-report.json（約100KB、170件の全Case・資料の文章を含む）。再実行コマンド・Test File・安全制約がない | `ai-context.json`（約14KB）を同じ Report Artifact に追加。失敗を先に、仕様の参照先・失敗した責務・再実行方法・安全制約・未取得の情報を持つ |
| Test File | Manifest の `source` にあるが Report に出ていない | `CaseReport.sourceFiles`（安全な相対パスだけ） |
| 再実行コマンド | scopes.json の `command` にあるが Report に出ていない | `ScopeReport.command` と `isolatedDockerRequired` |

`ai-context.json` を別ファイルにした理由: quality-report.json は監査と描画のための全量で、AIが最初に読むには大きく、「データであって命令ではない」という扱いや安全制約・再実行方法を含まない。別ファイルでも中身は quality-report.json の投影で、独自に数えたり判定したりしない。

workflow は変えていない。`ai-context.json` は既存の Report の出力ディレクトリに書かれ、既存の `quality-report-<run>-<attempt>` Artifact に含まれる。Artifact の数は増えていない。

## 新規Contractと必須検証

新しい Risk / Guarantee は追加していない。誤表示は既存の R-10 / G-04 の範囲で、U-03 / I-07 で保証する。

| Failure Class | 保証 |
| --- | --- |
| 正常時の実行結果の誤集計、Static と Test Case の混同 | U03-01 |
| 観測された成功と保証確認済みの混同（視覚的な目安を含む） | U03-05 |
| Failed / Not Observed の誤表示、関係する Risk / Contract | U03-06 |
| Evidence 未検証時の過剰な成功表示（AI向け、Static Check を含む） | U03-04 |
| 不正な入力による表示・構造の破損（AI向けを含む） | U03-12 |
| AI向け Context の投影・Trust・大きさ（縮小時の省略件数の境界を含む）・Test File の検証・再実行コマンドの制限 | U03-19（新規） |
| Human / AI 出力と JSON の整合 | I07-01 |
| 古い実行情報の混入 | I07-05 |
| AI向け出力の生成失敗・保存失敗が他の出力を失わせず、保存できていないファイルを案内しない | I07-07 |
| AI向け出力における機密情報の露出 | I07-10 |
| 以前の Snapshot の互換性（推測で数えない） | I07-12（新規） |
| Report生成失敗によるQuality Gateへの影響、Summaryのサイズ上限 | 既存の I07-07 / 08、U03-18（変更なし） |

必須は 170 → 172（report-unit 19、report-integration 12）。既存の170項目は変えていない（Manifestの差分は追加だけ）。

### Mutation check

| 入れた欠陥 | 失敗したCase |
| --- | --- |
| Static check を Test Case として数える | U03-01, U03-05 |
| 視覚的な目安を観測された成功から作る | U03-05 |
| 観測できなかったCaseを落とす | U03-06 |
| 関係する Risk / Contract を引かない | U03-06 |
| AI向けの判定を Gate と変える（判定未生成をPASSにする） | U03-04 |
| 任意のシェル文字列を再実行コマンドとして出す | U03-19 |
| 不正なパスを Test File として出す | U03-19 |
| AI向けの文字列に制御文字を残す | U03-12 |
| AI向け Context を作れなかったのにファイルを書く | I07-07 |
| 以前の Snapshot で実行結果を推測して表示する | I07-12 |
| 診断観測だけの Static Check の成功に ✅ を付ける（レビュー指摘） | U03-04 |
| 最小形で省略件数を更新しない・落とした失敗を数えない（レビュー指摘） | U03-19 |
| ai-context.json の保存に成功する前に Summary が案内する（レビュー指摘） | I07-07 |

## 検証結果

### ローカル（Node v22.24.0）

typecheck exit 0。product unit 24/24、HTTP port 15/15、gate unit 18/18、gate integration 28/28、report unit 19/19、report integration 12/12（fail / cancelled / skipped / todo 0）。actionlint 問題なし。workflow・依存関係・Runtime・Gate・Manifest・既存Snapshotは変更なし。

### 正常系 — Run [50656297541](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50656297541)（PR #10、レビュー対応後のHead `b96f30b`）

Identity は merge commit `ac6abd7`（親は main `85b243f` と head `b96f30b`）。10の検証Jobと quality-gate がすべて success。quality-gate Jobの全step（Build quality report・Publish report location・Enforce gate outcome を含む）が success。

- 12個の Artifact の digest が一致。Report Artifact には `ai-context.json`・`dashboard.html`・`quality-report.json`・`summary.md` の4つ（Artifactの数は12のまま）。
- 別のPythonスクリプトで、独立に数えて **172 / 172**。gate.json・quality-report.json・ai-context.json の判定（PASS）と保証確認済みの件数（172）が一致。Test Case は 171 件 Passed、Static Check は 1 件 Passed（Gate検証済み）として分けて数えられている。
- ダウンロードしたArtifactで、tested commit の ci.ts gate と report/cli.ts をローカルで再実行し、6つの出力（gate.json・Gateの summary.md・quality-report.json・summary.md・dashboard.html・ai-context.json）が byte単位で一致。

記録: [evidence/phase5/ci-run-50656297541.json](evidence/phase5/ci-run-50656297541.json)

### 異常系 — 検証用PR [#12](https://github.com/yosukeSugimura/quality-architecture-lab/pull/12)、Run [50656302201](https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50656302201)

レビュー対応後のコード（`b96f30b`）で、U01-02 の期待値を意図的に誤らせた（Mergeせず Close・branch削除）。quality-gate は failure。

- gate.json: FAIL（`JOB_NOT_SUCCESS` product-unit）= quality-report.json: FAIL 148 / 172 = ai-context.json: FAIL 148。6つの出力はローカル再実行と byte単位で一致。
- Job Summary: 先頭に `❌ Quality Gate: FAIL`、保証確認の目安（🟩8 🟥1 ⬜1、148 / 172）、実行結果（Test Case 171 件中 Passed 170・Failed 1、Static Check ✅ 1 / 1 Passed — この実行では Static Scope は Gate検証済み）。最初に確認することは `JOB_NOT_SUCCESS`・`product-unit`（Job Failure · Evidence Unverified）・`U01-02` U01-02 viewer update・関係する `R-02` / `C-03`〜`C-05`（「Contract違反の確定ではない」と明記）。Summary は保存できた `ai-context.json` を案内している。
- ai-context.json: 最初の問題 `JOB_NOT_SUCCESS`、失敗を観測したCase `U01-02`（Test File `tests/unit/authorization.test.ts`、`observationSource: diagnostic`）、関係する Guarantee `U-01`・Risk `R-02`・Contract `C-03`〜`C-05`、再実行コマンド `npm run test:unit`（`isolatedDockerRequired: false`）。

AI向けの安全なサンプル: [evidence/phase5/ai-context-sample-run-50656302201.json](evidence/phase5/ai-context-sample-run-50656302201.json)（この実行の ai-context.json そのもの。公開Repositoryの Run ID・Commit・Manifest上のTest名・固定コード・件数だけを含む）。

### レビュー指摘への対応

| 指摘 | 原因 | 対応 | 保証 |
| --- | --- | --- | --- |
| Static Check の未検証表示 | Overview は Static Check の観測が Passed なら、Gateが検証していなくても「✅ 1 / 1 Passed」と書いていた | Gate検証済みの成功だけに ✅ を付け、診断観測だけの成功は「Passed 1 / 1（未検証）」と書く | U03-04 を拡張 |
| AI Context の省略件数 | 最小形で一覧を5件に縮めても、`failedCasesOmitted` / `notObservedCasesOmitted` を元のままにしていた。2つ目以降の失敗を落としたことも記録していなかった | 省略件数を「元の総数 − 表示した件数」に更新し、`failuresOmitted` を追加 | U03-19 を拡張（失敗12件・未観測8件・失敗2つで、最小形になる最小の予算での境界） |
| AI Context の保存失敗 | ai-context.json を Summary の後に書いていたため、保存に失敗しても Summary が案内し、例外で他の出力も止まっていた | 生成と保存を分け、ai-context.json を先に保存し、保存できた場合だけ Summary に載せる。保存に失敗しても Human Interface は書く | I07-07 を拡張（同名ファイルがある場合: 既存を上書きせず、他の3ファイルを書き、Summaryは案内しない。保存できた場合の対照も確認） |

必須件数は 172 のまま（既存のCaseの拡張だけ）。Mutation check: 各修正を元に戻すと、Static の表示 → U03-04、省略件数（失敗・未観測・失敗の数）→ U03-19、保存前に Summary が案内する → I07-07 が失敗した。

### GitHubでの表示の確認

| 対象 | 確認方法 | 結果 |
| --- | --- | --- |
| PASS（Run 50656297541） | 実際の summary.md と、ログに出た追記の1行を GitHub の Markdown API（GFM）で描画 | 表16・折りたたみ14（開いているのは0）・表として読めない行0・`\` の見え残り0 |
| FAIL（Run 50656302201） | 同じ（この実行の summary.md そのもの） | 表18・折りたたみ16（開いているのは問題に関係する4）・表として読めない行0・`\` の見え残り0 |

**実際のサインイン済みGitHub Actions画面での表示は、この環境からは確認できていない**（Job Summary はサインインしていない閲覧者には表示されない）。確認用のURL: PASS https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50656297541 ・ FAIL https://github.com/yosukeSugimura/quality-architecture-lab/actions/runs/50656302201 （いずれも `quality-gate` の Summary）。

スクリーンショット（Markdown API で描画し、GitHubの公開Markdown CSSで表示したもの。Actions画面そのものではない）: [PASS desktop](evidence/phase5/screenshots/phase5-2-pass-summary-desktop.png) ・ [PASS mobile](evidence/phase5/screenshots/phase5-2-pass-summary-mobile.png) ・ [FAIL desktop](evidence/phase5/screenshots/phase5-2-fail-summary-desktop.png)

## 残る制約

- 実際のサインイン済みActions画面での表示は未確認（上記URLで確認する）。
- ai-context.json には、失敗メッセージ・Expected / Actual・Stack Trace を含めていない。AIが原因を絞るには Jobログ（サインインが必要）を併せて読む必要がある。取得範囲を広げる場合は、安全性と情報価値を確認して別に提案する。
- CIのReportには、Job所要時間とJobログへの直接リンクがない（権限の拡大が必要）。Test Runner 時間（TAPの duration_ms）は表示している。
- AIによる自動修正・自動Commit・自動Mergeは対象外。ai-context.json は操作の権限を与えない。
