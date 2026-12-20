# Reporting contract（G-04）

Status: Phase 5 — 実装済み。Phase 5.1 で GitHub Actions の Job Summary を日常の確認画面にした（[Step Summary](#step-summaryphase-51)）。Phase 5.2 で Human Interface と AI Interface に分けた（[Human / AI Interface](#human--ai-interfacephase-52)）。検証結果は [Phase 5](phase5.md) を参照。

## 目的

品質保証の実行結果を、人間が正しく理解し、判断し、調査を始められる形で表示する。テスト結果を並べることが目的ではない。情報の収集・集計・定型的な分類はシステムが行い、人間は技術的な判断に集中する。

人間がCI結果を確認するときの順序を、そのまま表示の順序にする。

1. 問題があるか（Gate Decision）
2. どこに問題があるか（Scope・Job）
3. 何が起きたのか（Failure Class・観測された経過）
4. どの保証に影響するのか（Guarantee）
5. 何から調べるべきか（調査開始地点）
6. 判断の根拠は何か（Evidence・Run・Commit）

## 責務と境界

```text
Reviewed Contract / Risk / Manifest（docs/, verification/*.json, scopes.json）
                 |
Execution Evidence（各JobのArtifact）
                 |
Evidence Collector（collector.ts, G-02）
                 |
         +-------+-----------------------------+
         |                                     |
 Quality Gate（decision.ts / cli.ts, G-01/G-03） Reporting Engine（verification/report/, G-04）
         |   gate.json ─────────────────────────> 読むだけ
 Merge Enforcement（Ruleset）                   |
                                     quality-report.json / Step Summary / dashboard.html
                                                |
                                          Human Decision
```

| 責務 | 担当 | Reportingがしないこと |
| --- | --- | --- |
| 合否判定 | Quality Gate（gate.json） | 合否を再判定しない。gate.json がなければ判定未生成として表示する |
| Merge可否 | GitHub Ruleset 29805645 | Merge可否を取得・表示しない。「Quality Gate条件を満たした」までを書く |
| Plan（Scope⇔Case） | [plan.ts](../verification/gate/plan.ts)（GateとReportingが共有） | Scope⇔Caseの割り当て規則を別に持たない |
| Risk / Contract / Guarantee | [guarantee-mapping.md](guarantee-mapping.md) ほか設計資料 | 対応表を別に持たない。資料の表を読むだけ（[traceability.ts](../verification/report/traceability.ts)） |
| Failure Classと調査開始地点 | [failure-classes.ts](../verification/report/failure-classes.ts) | Gateにないコードを作らない。Reporting側の観測は `REPORT_` で始まる別のコードにする |

Reportingの生成は、Merge条件ではない。workflowでは `Build quality report` と `Retain quality report` だけを `continue-on-error: true` にしている。最終の `Enforce gate outcome` は、従来どおり `evaluate` と `retain`（gate-decision の保存）の結果だけを見る。Reportの生成に失敗した場合、Step SummaryにはGate自身の `summary.md` を表示し、Reportを生成できなかったことを1行で付け加える。

一方で、Reportingの**テスト**（U-03 19件、I-07 12件）は必須Scope（`report-unit`、`report-integration`）としてQuality Gateに含める。誤った表示は人間の判断を誤らせる（R-10）ため、表示のContractは保証の対象にする。保証の対象にするのはReportingのテストであり、Reportの生成結果を必須にするわけではない。この2つは区別して扱う。

## 状態モデル

6つの状態を独立に表す。ある状態から別の状態を推測で埋めない。

| 状態 | 値 | 出どころ | 意味 |
| --- | --- | --- | --- |
| Gate Decision | PASS / FAIL / 判定未生成（UNAVAILABLE） | gate.json | gate.json がない・形式が不正・当該 Commit / Run / Attempt のものでない場合は UNAVAILABLE。PASSとは表示しない |
| Job Execution | Success / Failure / Skipped / Cancelled / Pending / Unknown | `needs`（CI）/ Jobs API（Snapshot） | 想定外の値や欠落は Unknown |
| Case Observation | Passed / Failed / Skipped / Cancelled / Todo / Not Observed | Gate検証済みScope、またはTAPの診断観測 | 観測できなかったCaseは Not Observed。推測で埋めない |
| Evidence Validation | Valid / Missing / Invalid / Unverified | gate.json の診断 | 下記の規則で決める |
| Guarantee | Verified / Violation Observed / Unverified / Not Applicable | Case と Evidence から導出 | 下記の規則で決める |
| Merge | （取得しない） | — | Ruleset・最新Revision・Branch状態はGitHub側で確認する |

### Evidence Validation の規則

- Gate PASS → 全Scope Valid。
- Gate UNAVAILABLE、または診断が省略された（`omitted > 0`）・Jobに紐付かない診断がある → どのScopeもValidにしない（Artifactを観測できたScopeは Unverified、観測できなかったScopeは Missing）。
- Gate FAIL で、診断がすべてJobに紐付く場合: そのScopeに診断がなければ Valid（collectorが当該Scopeを検証して問題なしとした）。診断があれば次の規則で決める。
  - `JOB_NOT_SUCCESS` / `INVALID_PLAN` → Unverified（GateがArtifactを見る前に止めた）。
  - `TRANSPORT_FAILED` → ArtifactがなければMissing、あればUnverified（集合全体の拒否のため、個別には未検証）。
  - それ以外（`IDENTITY_MISMATCH`、`RUNTIME_MISMATCH`、`INVALID_REPORT` など）→ Invalid。

この規則は「collectorが失敗したScopeは必ず1件以上の診断を、Job名付きで出す」というGate側の性質に依存する（[collector.ts](../verification/gate/collector.ts)、[cli.ts](../verification/gate/cli.ts)）。Gateの出力形式が変わると I-07 が失敗する。

### Guarantee の規則

- 必須Caseがすべて「Evidence Valid のScopeで観測」→ Verified。
- 1件以上のCaseで失敗を観測（診断観測を含む）→ Violation Observed。これは「失敗を観測した」という意味で、Product Contract違反と断定するものではない。Test自体や基盤の不具合の可能性も残る。
- それ以外 → Unverified。
- 条件付き保証（設計資料の Risk × Contract 表で `(Conditional)` と書かれたもの。現在は E-01）で必須Caseがない → Not Applicable。未検証・欠落としては数えず、Guaranteeの分母にも含めない。
- Guarantee IDを持たない必須検証（Infrastructure Safety、ADR 0003）は、Guarantee IDを作らずに別枠で表示する。

### 診断観測（Diagnostic Observation）

collectorは、Jobが成功しなかったScopeのTAPを読まずに失敗とする（短絡評価）。Reportingは、調査のために別の経路（[tap-observation.ts](../verification/report/tap-observation.ts)）で同じTAPを読む。

- 当該 Commit / Run / Attempt / Job と run.json が完全一致する場合だけ読む。旧Attemptや別RunのEvidenceは混ぜない。
- 読むのは、Manifestに載っている既知のTest名の結果行、`duration_ms`、`failureType: 'cancelledByParent'`、`PostgreSQL server_version_num` だけ。失敗メッセージ、YAML診断の中身、未知のTest名は出力しない。
- 結果は「診断観測（未検証）」と表示し、保証確認済みには数えない。

## Step Summary（Phase 5.1）

GitHub Actions の Run を開くだけで、日常の品質確認と失敗時の初期調査を終えられるようにする。HTML Dashboard は検索・絞り込み用の補助とする。Formatter（[markdown.ts](../verification/report/markdown.ts)）は `QualityReport` を並べて書くだけで、合否・集計・Guarantee状態・Failure分類・因果を作らない。

| 順 | Section | 表示 | 内容 |
| ---: | --- | --- | --- |
| 1 | Quality Overview | 常に | 判定、必須検証・Evidence・Guarantee・Job の4つの数。FAIL時は内訳（保証確認済みとCaseの観測を別に書く）。対象外（Conditional）、Merge可否を断定しない文、Commit / Run / Attempt |
| 2 | 最初に確認すること | FAIL・判定未生成 | Failure Class、対象Scope（Job状態つき）、失敗を観測したCase（診断観測・未検証）、確認できなくなるGuarantee、調査開始地点 |
| 3 | 観測された経過 | 因果をEvidenceから言えるとき | build.ts の chain をそのまま番号付きで |
| 4 | Scope別の検証状態 | 常に | 全Scopeを1つの表で。合計行つき。FAILでは問題のあるScopeを先に、Case観測とGate診断の列を追加 |
| 5 | Failure Diagnostics | FAIL（開く） | 最初の問題以外の問題と、gate.json の診断（Reason Code・Scope・Case・Guarantee） |
| 6 | Guarantee Matrix | 折りたたみ。確認できていないGuaranteeがあれば開く | 確認できていないGuaranteeを先に、対象外を最後に。分母に対象外を含めない。Guarantee別の件数は合計しない |
| 7 | Test Layer Distribution | 折りたたみ | Test Layer別の必須・保証確認。E2E は Conditional。比率は品質スコアではない |
| 8 | 個別の検証結果 | 折りたたみ。失敗・cancelを観測したScopeだけ開く | Scopeごとに Case・Test名・Guarantee・観測・保証。開いたScopeでは失敗したCaseだけを先に見せ、残りは閉じた入れ子にする。診断観測の成功には ✅ を付けない |
| 9 | Evidence Details | 折りたたみ | 識別情報、Gate判定、Runtime、Scope別の Manifest・Job・Evidence・Gateが確認する項目（`gateChecks`）・Test時間 |
| 10 | 詳細レポート | 常に | Runへのリンク、Report Artifact名と中身、Commitに固定した設計資料へのリンク、ポートフォリオのSnapshotとの区別 |

- 同じ問題を2つのSectionに出さない（最初の問題は Failure Diagnostics に重複させない）。
- `gateChecks` は、Gate（collector.ts）がそのScopeで確認する項目をPlanから導出したもの。Evidence が Valid のときだけ「すべて確認済み」を意味し、それ以外では確認済みと扱わない。
- **大きさの上限**: GitHub の Job Summary は 1 step あたり 1MiB まで（超えるとSummaryのuploadが失敗する。stepやJobの結果は変わらない）。既定の予算は 900KiB で、`renderMarkdown` の出力は**必ず予算以内**になる。超える場合は次の順に縮退する。どの段階でも判定は `QualityReport`（Gateの判定）のまま変えない。
  1. 通常の表示のまま、個別の検証結果を「全件」→「未確認のCaseだけ」→「省略」の順に減らし、省略した件数と完全なReportの場所を書く。
  2. それでも超える場合は **Minimal Summary**: 判定、必須件数（必須検証・Evidence・Guarantee・Job）、最初に確認すること（対象Scope・失敗を観測したCaseは10件まで、超過は件数）、省略したSectionの明示、詳細レポートへの参照だけを出す。
  3. Minimal Summary も超える場合は、固定の最小表示（判定・必須件数・Artifactを見るよう案内する文）。最後は行・文字の途中で切らずに予算以内へ切り詰める。
  1つの値（Test名など）は160文字で切り詰める。
- **Report Artifactへの導線**: summary.md は Artifact の保存より前に作られるため、保存できたかどうかを書かない。保存stepの後の「Publish report location」step（[artifact-notice.ts](../verification/report/artifact-notice.ts)）が1行を追記する。保存できた場合だけ upload-artifact の出力 `artifact-url` にリンクし、当該Repository・当該RunのURL以外にはリンクしない。保存できなかった場合は「保存されていません」と書く。追加の権限は使わない。
- **設計資料へのリンク**: 検証対象のCommitに固定する。そのCommitに存在しない資料へのリンクは作らない。
- **Escape**: 表のセルなどMarkdownの文脈は `escapeMarkdown`。`<summary>` の中はHTMLの文脈なので `escapeHtmlText`。コードスパン（`` `...` ``）の中ではバックスラッシュエスケープが効かず、そのまま表示されるため、`escapeMarkdown` を使わない。改行・バッククォート・縦棒（`\|`）だけを処理する。出力に現れるHTMLタグは details / summary / strong / code だけ。
- **閲覧**: Job Summary は、サインインしていない閲覧者には表示されなかった（公開Repositoryで観測。Runページ自体は表示される）。

## Human / AI Interface（Phase 5.2）

同じ Structured Evidence Model（`QualityReport`）を、2つの利用者に向けて描画する。どちらも合否を判定せず、Gate の判定（gate.json）を写す。

```text
gate.json（Quality Gate の判定・正本）＋ Artifact ＋ レビュー済みPlan・設計資料
                              │
                    build.ts → QualityReport（quality-report.json）
                 ┌────────────┴─────────────┐
     Human Interface                      AI Interface
     Job Summary（markdown.ts）           ai-context.json（ai-context.ts）
     状態を見て、判断・対応する              仕様の参照先・失敗した責務・再検証の方法をたどる
                 └──── dashboard.html（詳細な検索・絞り込み。日常の閲覧手段ではない）
```

| | Human Interface | AI Interface |
| --- | --- | --- |
| 出力 | GitHub Actions の Job Summary（Artifactを取得しなくても見える） | Report Artifact 内の `ai-context.json` |
| 目的 | 状態を把握し、判断し、最初の調査を始める | Artifactを取得した後、仕様の参照先・どの責務で何が失敗したか・直した後に何を再実行するかを、自力でたどる |
| 内容 | 判定、保証確認の目安（10マス）、Test Case と Static Check の実行結果、Evidence / Guarantee / Job、Scope別の実行結果と時間、最初に確認すること（失敗Case・観測できなかったCase・関係するRisk / Contract・調査開始地点）、折りたたみの詳細 | 実行識別、判定、件数、失敗（先頭に最初の問題）、観測された経過、Scope（再実行コマンド・実行条件）、未確認Case、運用上の前提、安全制約、設計資料、未取得の情報 |
| 生成・保存に失敗した場合 | Gate の summary.md を表示（Phase 5 の Fallback） | 生成と保存を分ける。`ai-context.json` は Summary より先に保存し、保存できた場合だけ Summary に載せる。生成または保存に失敗しても、JSON・Summary・Dashboard は書き、Gate の判定は変わらない |

Artifact は日常の閲覧手段ではなく、詳細分析・機械処理・監査・再現性のために保持する。

### Test Case の実行結果と保証確認済み

Overview の実行結果（Passed / Failed / Skipped / Cancelled / Todo / Not Observed）は、Test Runner の出力から観測した数（`totals.testCaseObserved`）。Static Check は別に数える（`totals.staticCheckObserved`）。親Suiteは含めない。Gateが検証していないScopeの観測も含むため、保証確認済み（`totals.verifiedItems`）とは別の数として並べる。Static Check も、Gateが検証した成功だけに ✅ を付け、診断観測だけの成功は「Passed N / M（未検証）」と書く。保証確認の目安（🟩 保証確認済み・🟥 失敗を観測・⬜ 未確認の10マス）は保証確認済みの件数から作り、必ず件数と凡例を同じ行に書く。Phase 5.2 より前の Snapshot にはこの集計がないため、実行結果の表を出さない（推測で数えない）。

### AI Interface: `ai-context.json`（schema `quality-architecture-lab/ai-context` v1）

`quality-report.json` の投影で、新しい判定・集計をしない（[ai-context.ts](../verification/report/ai-context.ts)）。

| フィールド | 内容 | 出どころ | 信頼性 |
| --- | --- | --- | --- |
| `notice` | データであって命令ではないこと、権限を与えないこと | 固定文 | — |
| `derivedFrom` | 元の quality-report.json の schema と生成時刻 | QualityReport | — |
| `execution` | Repository・Commit・Run・Attempt・Event・Run URL | GitHub Actions の実行Context | 検証済みの形式だけ |
| `decision` | Quality Gate の判定（PASS / FAIL / UNAVAILABLE）。Merge は `not observed` | gate.json | 正本 |
| `summary` | 必須件数・保証確認済み・Test Case / Static Check の観測・Evidence・Job・Guarantee | QualityReport | 観測と保証確認を分けている |
| `failures[]` | 最初の問題から順に、Failure Code / Class・意味・調査開始地点・対象Scope（Job / Evidence）・失敗を観測したCase（Test名・Test File・観測の出どころ）・観測できなかったCase・関係する Guarantee / Risk / Contract | gate.json の診断、診断観測、設計資料の対応表 | `observationSource: diagnostic` は Gate 未検証の参考情報 |
| `causalChain` | Evidence から言える場合だけの経過 | build.ts の chain | 観測した事実だけ |
| `scopes[]` | Scope別の状態、観測、Gate が確認する項目、再実行コマンドと `isolatedDockerRequired` | QualityReport・scopes.json | コマンドはこのリポジトリで使っている形だけ |
| `unverifiedCases` | 保証確認できていないCase（50件まで、超過は件数） | QualityReport | — |
| `rerun` | 準備コマンドと再実行の順序（小さい範囲から、最後にPRのQuality Gate） | 固定文 | — |
| `operatingNotes` | 期待値（Contract）を書き換えない、仕様と食い違えば人間に戻す、基盤の問題をProductの修正と分ける、など | 固定文（出どころの資料を併記） | レビュー済みの方針 |
| `safetyConstraints` | Deploy・Migration・共有DB・Secret・外部への書き込み・直接Push・Mergeの禁止、実DB Scopeの実行条件 | ADR 0003・Merge Contract | このファイルは権限を与えない |
| `documents` | Commit に固定した設計資料のURL（そのCommitに存在するものだけ） | QualityReport | GitHub の https URL だけ |
| `unknowns` | 取得していない情報（失敗メッセージ、Expected / Actual、Stack Trace、Merge可否、CI内のJob所要時間、判定未生成の理由、観測に使わなかったScope） | QualityReport と固定文 | — |

Trust / Safety:

- Artifact 由来の文字列は信頼できない入力として扱う。値は制御文字（改行を含む）を除き、200文字で切り詰める。URL は GitHub の https URL だけ、Test File はリポジトリ内の安全な相対パス（`src/` `tests/` `verification/` `docs/`、`..` なし）だけを出す。
- 失敗メッセージ・Expected / Actual・Stack Trace・TAP の YAML 診断は含めない（Phase 5 からの方針。取得範囲を広げる場合は、安全性と情報価値を確認して別に提案する）。
- 旧Run・旧Attempt の観測は QualityReport の段階で除かれる（I07-05）。
- 出力は 256KiB まで。超える場合は未確認Caseの一覧を省き、それでも超える場合は判定・件数・最初の問題・安全制約だけの最小形にする（`truncated` に明記）。最小形では一覧を5件に縮め、省略件数（`failedCasesOmitted` / `notObservedCasesOmitted`）を「元の総数 − 表示した件数」に更新し、落とした失敗の数を `failuresOmitted` に書く。それでも収まらない場合は生成しない。
- AI による自動修正・自動Commit・自動Merge は対象外。このファイルは操作の権限を与えない。

## 集計Contract

- 必須件数・Scope数・Test Layer・Guaranteeは、Plan（scopes.json + Manifest）と設計資料から導出する。数値をハードコードしない。
- Static check（`STATIC-TYPECHECK`）とTest Caseを区別して数える。
- 親Suite（実DB Scopeの入れ物）は必須Caseとして数えない。
- 1つのCaseが複数のGuaranteeに対応しても、全体件数では1回だけ数える。Guarantee別の件数は、Guaranteeごとに数える。
- 「観測された実行結果（Observed Passed 等）」と「保証確認済み（Verified）」は別の数として出す。
- Test Layerの比率は品質スコアとして扱わない。E2Eは Conditional として行だけ表示する。
- JSON・Markdown・HTMLは、同じ `QualityReport` から描画する。Formatterは数え直さない。

## Failure表示

- Failure Classの対応表は Gate のコードだけを持つ。表にないコードは Unclassified として、そのまま表示する。
- 最初に確認すべき問題は、上流から順に選ぶ: Decision Output → Manifest Integrity → Job Execution → Evidence Transport → Execution Identity → Runtime Verification → Static Check → Report Format → Verification Result。
- 同じコードの中では、Job状態が Failure のScopeを先に並べる。
- 因果関係は、Evidenceから明確な場合だけ「観測された経過」として示す。
  - 上流Jobの Failure → 依存Jobの Skipped（workflowの `needs` で依存を確認できる場合だけ）→ Evidence不足 → FAIL。
  - 全Job Success → 一部ScopeのArtifactを観測できない → `TRANSPORT_FAILED` で全Scope拒否 → FAIL。
  - それ以外は、観測された事実だけを並べる。
- skip / cancel されたJobにArtifactがないことは、別の問題としては数えない（結果であるため）。
- 調査開始地点は、どこから見始めるかの案内であり、原因の断定や修正方法ではない。

## Trust Model

- Artifactは検証対象のJob自身が書くため、信頼できない入力として扱う。通常ファイルだけを上限サイズ以内で読む（symlinkは読まない）。不正なUTF-8は読まない。
- 表示する文字列は、Markdownでは `escapeMarkdown`、HTMLでは `escapeHtml` を必ず通す。Manifest由来のTest名も対象にする。
- HTMLはすべてサーバー側で描画する。スクリプトは検索・絞り込みだけの固定の1つで、Content-Security-Policy の `script-src 'sha256-…'` で許可する。外部への通信はしない（`default-src 'none'`）。
- リンクは GitHub の https URL とページ内アンカーだけを出す。
- gate.json の内容も検証してから使う（コードとIDは安全な形式だけ、Job名は計画にあるものだけ）。
- Phase 4と同じく、悪意あるPRがworkflow・Manifest・Gate・Reportingを書き換えることへの完全な真正性保証は範囲外（Reviewで担保する）。

## Scope / Out of Scope

対象:

- 単一RunのReport（CI: quality-gate Job内で生成）
- 過去Runの Sanitized Snapshot と履歴分析（ローカルで再構成。[docs/evidence/phase5/](evidence/phase5/)）
- Portfolio向けの静的Dashboard（Snapshotから描画）

対象外:

- Merge可否の取得（GitHub APIの権限拡大が必要になるため）
- CI内でのJob所要時間とJobログへのリンク（`needs` には含まれず、取得には `actions: read` の権限が要る）。Snapshotでは Jobs API の記録から表示する
- 履歴の自動収集（Scheduled Workflow・書き込み権限・外部ストレージが必要になるため。必要性を確認してから別途判断する）
- Flakyの判定は、同じCommit・同じRuntimeで結果が観測されたRunが2つ以上ある場合だけ行う。現在のデータには該当するRunがないため「分析不能」と表示する

## Test Strategy

| Layer | 対象 | Guarantee |
| --- | --- | --- |
| Static | `QualityReport` の型、Gateの全コードの分類（`Record<GateCode, …>` の網羅性） | S-01 の typecheck に含まれる |
| Unit | Gate判定の写し方、Evidence状態、診断観測を数えないこと、Guarantee状態、重複計上の防止、Test Layer、Failure分類、因果、TAP観測、Markdown / HTMLのEscape（コードスパン・`<summary>` を含む）、Traceability読み取り、履歴比較の条件、Job状態、Step Summaryの順序と開閉（U03-17）、大きさの上限と省略の明示（U03-18）、Test Case と Static Check の観測の区別と保証確認との区別（U03-01 / 05）、失敗・観測できなかったCase・関係するRisk / Contract（U03-06）、AI Context の投影・Trust・大きさ（U03-19） | U-03（19件） |
| Integration | 実際の `ci.ts prepare → ci.ts gate → report/cli.ts` をサブプロセスで実行: 正常、Job失敗、Static失敗とskip、Artifact欠落、旧Attempt、判定未生成、書き込み失敗、Gate入出力への副作用なし、実際のPlanと設計資料の整合（Commitに存在しない資料へのリンクを作らないことを含む）、秘密値の非出力、Report Artifactの保存結果の表示（I07-11）、ai-context.json と他の出力の整合・旧Attemptの除外・生成失敗時の分離・秘密値の非出力（I07-01 / 05 / 07 / 10）、以前の Snapshot の互換性（I07-12） | I-07（12件） |
| Browser | CSP下での検索・絞り込み、キーボード操作、モバイル幅、スクリーンショット | 必須Gateには含めない（下記） |

### E-01 とブラウザ検証

E-01（C-09）は「Productの」UIが API の拒否・異常を成功と表示しないことの保証であり、Product Contract に属する。Dashboardは Product の UI ではなく、検証基盤の出力を表示する独立した Reporting UI であるため、E-01 は引き続き Conditional（対象外）とする。

Dashboardの表示内容（件数・状態・Escape）は U-03 / I-07 で保証する。実ブラウザでなければ確認できないもの（CSPの下でスクリプトが動くこと、絞り込み、キーボード操作、モバイル幅）は、[browser-check.ts](../verification/report/browser-check.ts) でローカルのChromeを使って確認し、結果をEvidenceとして記録する。必須Gateには含めない。理由は次の2つ。

- Playwright等の依存とブラウザをCIに追加すると、Lockfileと実行環境が変わる。
- Dashboardの操作が壊れても、Gateの判定とMerge Enforcementには影響しない。

## 再現方法

```sh
npm run test:unit:report          # U-03
npm run test:integration:report   # I-07
# 公開用Snapshotから Dashboard を描画する（いつでも再現可能）
node --experimental-strip-types verification/report/snapshot.ts render docs/evidence/phase5/index.json /tmp/dashboards
# ブラウザ確認（ローカルのChromeが必要）
node --experimental-strip-types verification/report/browser-check.ts /tmp/dashboards /tmp/screenshots
```
