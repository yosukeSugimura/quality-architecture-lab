// HTML Dashboard Formatter: QualityReport → 単一ファイルのHTML（詳細調査用）。
//
// - インターネット接続・外部ライブラリ不要。Artifactからダウンロードしてローカルのブラウザで開ける。
// - 内容はすべてサーバー側（この関数）で描画する。JavaScriptは検索・絞り込みだけに使い、
//   JavaScriptが無効でも全情報を読める。
// - 値はすべて escapeHtml を通す。外部由来の文字列をHTMLやスクリプトとして解釈させない。
//   スクリプトはこのファイルに固定した1つだけで、Content-Security-Policy のハッシュで許可する。
// - 人間の判断順序: 判定 → （失敗時）最初に確認すること → 判断材料 → 影響範囲 → 詳細。
//
// 担当しないこと: 集計（build.ts）。ここでは数え直さず、QualityReport の値をそのまま描画する。
import {createHash} from "node:crypto";
import type {HistoryAnalysis} from "./history.ts";
import {
  evidenceLabels,
  formatDuration,
  gateLabels,
  guaranteeLabels,
  jobLabels,
  observationLabels,
  safeLinkUrl,
  sameFailure,
  shortSha,
  sourceLabels,
  stateDefinitions,
} from "./labels.ts";
import type {Label} from "./labels.ts";
import type {CaseReport, FailureItem, QualityReport, ScopeReport} from "./model.ts";

export function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const h = escapeHtml;

function badge(value: Label, extra = ""): string {
  return '<span class="badge tone-' + value.tone + '"' + extra + '><span aria-hidden="true">' + value.icon
    + "</span> " + h(value.text) + "</span>";
}

function link(url: string | undefined, text: string): string {
  const safe = safeLinkUrl(url);
  return safe ? '<a href="' + h(safe) + '" rel="noopener noreferrer">' + h(text) + "</a>" : h(text);
}

function tableWrap(caption: string, head: string[], rows: string[], attributes = ""): string {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="' + h(caption) + '"><table' + attributes + ">"
    + '<caption class="visually-hidden">' + h(caption) + "</caption>"
    + "<thead><tr>" + head.map(cell => '<th scope="col">' + h(cell) + "</th>").join("") + "</tr></thead>"
    + "<tbody>" + rows.join("") + "</tbody></table></div>";
}

// 横棒: 保証確認済み（good）・失敗を観測（critical）・未確認（track）。色だけでなく数値と凡例を併記する。
function progressBar(verified: number, failed: number, required: number, label: string): string {
  if (required === 0) return '<div class="bar bar-empty" aria-hidden="true"></div>';
  const percent = (value: number) => (value / required * 100).toFixed(3) + "%";
  const rest = required - verified - failed;
  const title = label + ": 保証確認 " + verified + " / " + required + (failed ? "、失敗を観測 " + failed : "") + (rest ? "、未確認 " + rest : "");
  return '<div class="bar" role="img" aria-label="' + h(title) + '" title="' + h(title) + '">'
    + (verified ? '<span class="seg seg-ok" style="width:' + percent(verified) + '"></span>' : "")
    + (failed ? '<span class="seg seg-bad" style="width:' + percent(failed) + '"></span>' : "")
    + (rest > 0 ? '<span class="seg seg-rest" style="width:' + percent(rest) + '"></span>' : "")
    + "</div>";
}

// ---------------------------------------------------------------------------
// セクション
// ---------------------------------------------------------------------------

function overview(report: QualityReport): string {
  const gate = gateLabels[report.gate.decision];
  const {totals, execution, runtime} = report;
  const tile = (title: string, value: string, note: string) =>
    '<div class="tile"><div class="tile-title">' + h(title) + '</div><div class="tile-value">' + value
    + '</div><div class="tile-note">' + note + "</div></div>";
  const conditional = report.guarantees.filter(item => item.state === "Not Applicable").map(item => item.id);
  const tiles = [
    tile("必須検証", h(totals.verifiedItems) + ' <span class="of">/ ' + h(totals.requiredItems) + "</span>",
      "保証確認済み（Static " + h(totals.staticChecks) + " + Test Case " + h(totals.testCases) + "）"),
    tile("Evidence Scope", h(totals.evidenceScopes.Valid) + ' <span class="of">/ ' + h(totals.scopeCount) + "</span>",
      "Valid" + countsNote(totals.evidenceScopes, "Valid")),
    tile("Job Execution", h(totals.jobs.Success) + ' <span class="of">/ ' + h(totals.scopeCount) + "</span>",
      "Success" + countsNote(totals.jobs, "Success")),
    // 分母は対象のGuaranteeだけ。条件付きで対象外のものは別に書く（未確認と混同しない）。
    tile("Guarantee", h(totals.guarantees.Verified) + ' <span class="of">/ '
      + h(report.guarantees.length - totals.guarantees["Not Applicable"]) + "</span>",
      "Verified" + countsNote({...totals.guarantees, "Not Applicable": 0}, "Verified")
        + (conditional.length ? " · 対象外 " + h(conditional.join(", ")) + "（Conditional）" : "")),
  ].join("");

  const runUrl = safeLinkUrl(execution.runUrl);
  const meta = [
    ["Repository", h(execution.repository)],
    ["Commit", "<code>" + h(execution.commit) + "</code>"],
    ["Run / Attempt", (runUrl ? link(runUrl, execution.runId) : h(execution.runId)) + " / " + h(execution.attempt)],
    ...(execution.event ? [["Event", h(execution.event) + (execution.ref ? " · " + h(execution.ref) : "")]] : []),
    ...(execution.runStartedAt ? [["Run開始", h(execution.runStartedAt)]] : []),
    // CIでは Report を生成した時刻、Snapshotでは Snapshot を作成した時刻（Runの時刻ではない）。
    [report.source === "ci" ? "Report生成（CI）" : "Snapshot作成", h(report.generatedAt)],
    ...(runtime.node ? [["Node", h(runtime.node)]] : []),
    ...(runtime.postgresServerVersion ? [["PostgreSQL", "server_version_num " + h(runtime.postgresServerVersion)]] : []),
  ].map(([key, value]) => "<div><dt>" + h(key) + "</dt><dd>" + value + "</dd></div>").join("");

  return '<section aria-labelledby="overview-title" class="overview tone-' + gate.tone + '">'
    + '<h2 id="overview-title" class="decision"><span aria-hidden="true">' + gate.icon + "</span> Quality Gate: " + h(gate.text) + "</h2>"
    + '<p class="headline">' + h(gate.headline) + "</p>"
    + (report.gate.decision === "FAIL" || report.gate.decision === "UNAVAILABLE" ? primaryIssue(report) : "")
    + '<div class="tiles">' + tiles + "</div>"
    + '<p class="merge"><strong>Merge:</strong> ' + h(report.merge.statement) + "</p>"
    + '<dl class="meta">' + meta + "</dl></section>";
}

function countsNote(counts: Record<string, number>, exclude: string): string {
  const parts = Object.entries(counts).filter(([key, value]) => key !== exclude && value > 0).map(([key, value]) => h(key) + " " + h(value));
  return parts.length ? "（" + parts.join(" · ") + "）" : "";
}

function failureCard(report: QualityReport, item: FailureItem, primary: boolean): string {
  const origin = item.origin === "gate" ? "Gateのコード" : "Reportingの観測（Gateのコードではない）";
  // 対象Scopeは Job状態つきで、Failure を先に並べる（build.ts の順序）。
  const scopeWithState = (job: string) => {
    const state = report.scopes.find(scope => scope.job === job)?.jobState ?? "Unknown";
    return "<code>" + h(job) + '</code> <span class="sub">' + h(state) + "</span>";
  };
  const rows = [
    ["意味", h(item.meaning)],
    ["対象Scope（Job状態）", item.jobs.length ? item.jobs.map(scopeWithState).join("、 ") : "—"],
    ...(item.caseIds.length ? [["対象Case", item.caseIds.map(id => "<code>" + h(id) + "</code>").join(" ")]] : []),
    ...(item.observedFailedCases.length
      ? [["失敗を観測したCase", item.observedFailedCases.map(id => "<code>" + h(id) + "</code>").join(" ") + ' <span class="sub">診断観測（未検証）</span>']]
      : []),
    ["確認できなくなるGuarantee", item.affectedGuarantees.length ? item.affectedGuarantees.map(id => "<code>" + h(id) + "</code>").join(" ") : "—"],
    ["調査開始地点", h(item.investigation)],
  ].map(([key, value]) => "<div><dt>" + h(key) + "</dt><dd>" + value + "</dd></div>").join("");
  return '<article class="failure' + (primary ? " failure-primary" : "") + '">'
    + "<h3><code>" + h(item.code) + "</code> <span class=\"class\">" + h(item.failureClass) + '</span></h3>'
    + '<p class="origin">' + h(origin) + "</p><dl>" + rows + "</dl></article>";
}

function primaryIssue(report: QualityReport): string {
  const primary = report.failures.primary;
  if (!primary) return "";
  const chain = report.failures.chain
    ? '<div class="chain"><h3>観測された経過</h3><ol>' + report.failures.chain.steps.map(step => "<li>" + h(step) + "</li>").join("") + "</ol></div>"
    : "";
  return '<div class="primary"><h3 class="primary-title">最初に確認すること</h3>' + failureCard(report, primary, true) + chain + "</div>";
}

function distribution(report: QualityReport): string {
  const layerRows = report.layers.map(layer => {
    const failed = report.cases.filter(item => item.testLayer === layer.testLayer && item.observation === "Failed").length;
    return '<div class="dist-row"><div class="dist-label">' + h(layer.testLayer)
      + (layer.conditional ? ' <span class="badge tone-muted">Conditional</span>' : "") + "</div>"
      + (layer.conditional
        ? '<div class="dist-note">必須Scopeなし（独自の画面契約を持つUIを導入した場合だけ追加）</div><div class="dist-count">—</div>'
        : progressBar(layer.verified, failed, layer.required, layer.testLayer) + '<div class="dist-count">' + h(layer.verified) + " / " + h(layer.required) + "</div>")
      + "</div>";
  }).join("");
  const scopeRows = report.scopes.map(scope =>
    '<div class="dist-row"><div class="dist-label"><code>' + h(scope.job) + '</code> <span class="sub">' + h(scope.testLayer) + "</span></div>"
    + progressBar(scope.verified, scope.observed.Failed, scope.required, scope.job)
    + '<div class="dist-count">' + h(scope.verified) + " / " + h(scope.required) + "</div></div>").join("");
  return '<section aria-labelledby="dist-title"><h2 id="dist-title">Verification Distribution</h2>'
    + '<p class="lead">必須検証がどのTest Layer・Scopeに配置され、どこまで保証確認できたか。件数の比率は品質スコアではありません。</p>'
    + '<div class="legend" aria-hidden="true"><span><i class="key seg-ok"></i>保証確認済み</span><span><i class="key seg-bad"></i>失敗を観測</span><span><i class="key seg-rest"></i>未確認</span></div>'
    + '<div class="dist-grid"><div><h3>Test Layer</h3>' + layerRows + "</div><div><h3>Scope</h3>" + scopeRows + "</div></div></section>";
}

function guaranteeMatrix(report: QualityReport): string {
  const risks = new Map(report.traceability.risks.map(risk => [risk.id, risk]));
  const contracts = new Map(report.traceability.contracts.map(contract => [contract.id, contract]));
  const idWithTitle = (id: string, title: string | undefined) =>
    '<abbr title="' + h(title ?? "") + '">' + h(id) + "</abbr>";
  const rows = report.guarantees.map(item =>
    '<tr class="state-' + guaranteeLabels[item.state].tone + '"><th scope="row"><code>' + h(item.id) + "</code></th>"
    + "<td>" + item.risks.map(id => idWithTitle(id, risks.get(id)?.description)).join(", ") + "</td>"
    + "<td>" + item.contracts.map(id => idWithTitle(id, contracts.get(id)?.summary)).join(", ") + "</td>"
    + "<td>" + h(item.primaryLayer) + "</td>"
    + "<td>" + (item.testLayers.length ? h(item.testLayers.join(", ")) : "—") + "</td>"
    + "<td>" + (item.scopes.length ? item.scopes.map(job => "<code>" + h(job) + "</code>").join(" ") : "—") + "</td>"
    + '<td class="num">' + h(item.verified) + " / " + h(item.required) + "</td>"
    + "<td>" + badge(guaranteeLabels[item.state]) + (item.conditional ? ' <span class="sub">Conditional</span>' : "") + "</td></tr>");
  for (const item of report.nonGuaranteeScopes) {
    rows.push('<tr class="state-' + guaranteeLabels[item.state].tone + '"><th scope="row">—</th><td colspan="4">' + h(item.basis)
      + "</td><td><code>" + h(item.job) + '</code></td><td class="num">' + h(item.verified) + " / " + h(item.required) + "</td><td>"
      + badge(guaranteeLabels[item.state]) + "</td></tr>");
  }
  const documents = Object.entries(report.traceability.documents)
    .map(([name, url]) => "<li>" + link(url, name) + "</li>").join("");
  const riskList = report.traceability.risks.map(risk =>
    "<li><code>" + h(risk.id) + "</code> " + h(risk.description) + ' <span class="sub">' + h(risk.priority) + "</span></li>").join("");
  const contractList = report.traceability.contracts.map(contract =>
    "<li><code>" + h(contract.id) + "</code> " + h(contract.summary) + "</li>").join("");
  return '<section aria-labelledby="matrix-title"><h2 id="matrix-title">Guarantee Matrix</h2>'
    + '<p class="lead">Risk → Contract → Guarantee → Test Layer → Case → Evidence の対応です。正本は設計資料で、このReportは資料の表を読み取って表示しています。'
    + "Not Applicable は条件付き保証が現在の対象外であることを示し、未確認・欠落とは区別しています。</p>"
    + tableWrap("Guarantee Matrix", ["Guarantee", "Risk", "Contract", "主な層（資料）", "Test Layer", "Scope", "保証確認", "状態"], rows)
    + '<details><summary>Risk・Contractの定義（設計資料から）</summary><div class="two-col"><div><h3>Risk</h3><ul class="plain">' + riskList
    + '</ul></div><div><h3>Contract</h3><ul class="plain">' + contractList + "</ul></div></div></details>"
    + (documents ? '<p class="docs">正本: </p><ul class="inline">' + documents + "</ul>" : "")
    + "</section>";
}

function failureExplorer(report: QualityReport): string {
  const body = report.failures.items.length
    ? report.failures.items.map(item => failureCard(report, item, sameFailure(item, report.failures.primary))).join("")
    : '<p class="empty"><span aria-hidden="true">✅</span> Gateの診断・Reportingの観測ともに、問題は記録されていません。</p>';
  return '<section aria-labelledby="failure-title"><h2 id="failure-title">Failure Explorer</h2>'
    + '<p class="lead">Gateのコードを正本として、Failure Classと調査開始地点を示します。調査開始地点は原因の断定ではありません。上流（実行・取得・識別）の問題から順に並べています。</p>'
    + body + "</section>";
}

function scopeDetail(scope: ScopeReport, cases: CaseReport[]): string {
  const problem = scope.evidence !== "Valid";
  const fields = [
    ["Test Layer / Domain", h(scope.testLayer) + " · " + h(scope.domain)],
    ["Manifest", "<code>" + h(scope.manifest) + "</code> · layer <code>" + h(scope.layer) + "</code>"],
    ["Job", badge(jobLabels[scope.jobState]) + (scope.jobUrl ? " " + link(scope.jobUrl, "Jobログ") : "")
      + (scope.jobDurationMs !== undefined ? ' <span class="sub">所要 ' + h(formatDuration(scope.jobDurationMs)) + "</span>" : "")],
    ["Evidence", badge(evidenceLabels[scope.evidence]) + " " + h(sourceLabels[scope.observationSource])
      + (scope.observationNote === "IDENTITY_NOT_CURRENT" ? '<br><span class="sub">Artifactの識別情報が当該Run / Attemptと一致しないため、観測に使っていません</span>' : "")
      + (scope.observationNote === "REPORT_UNREADABLE" ? '<br><span class="sub">Reportを読み取れませんでした</span>' : "")
      + (!scope.artifactObserved ? '<br><span class="sub">当該AttemptのArtifactを観測できませんでした</span>' : "")],
    ["保証確認", h(scope.verified) + " / " + h(scope.required)],
    ["Test Runner時間", h(formatDuration(scope.testDurationMs))],
    ["Gate診断", scope.reasons.length ? scope.reasons.map(reason => "<code>" + h(reason.code) + "</code>").join(" ") : "なし"],
    ["Guarantee", scope.guarantees.length ? scope.guarantees.map(id => "<code>" + h(id) + "</code>").join(" ") : "—（Guarantee IDなし）"],
  ].map(([key, value]) => "<div><dt>" + h(key) + "</dt><dd>" + value + "</dd></div>").join("");
  const rows = cases.map(item => "<tr><td><code>" + h(item.id) + '</code></td><td class="name">' + h(item.testName) + "</td><td>"
    + badge(observationLabels[item.observation]) + "</td><td>" + h(item.durationMs === undefined ? "—" : formatDuration(item.durationMs)) + "</td></tr>");
  return '<details class="scope" data-problem="' + (problem ? "true" : "false") + '"' + (problem ? " open" : "") + ">"
    + "<summary><code>" + h(scope.job) + "</code> " + badge(evidenceLabels[scope.evidence]) + " "
    + '<span class="sub">' + h(scope.verified) + " / " + h(scope.required) + " · Job " + h(scope.jobState) + "</span></summary>"
    + '<dl class="fields">' + fields + "</dl>"
    + tableWrap(scope.job + " の必須項目", ["Case", "Test名", "観測", "時間"], rows) + "</details>";
}

function scopeExplorer(report: QualityReport): string {
  const details = report.scopes.map(scope => scopeDetail(scope, report.cases.filter(item => item.job === scope.job))).join("");
  return '<section aria-labelledby="scope-title"><h2 id="scope-title">Scope Explorer</h2>'
    + '<p class="lead">問題のあるScopeは最初から開いています。</p>'
    + '<div class="controls"><label><input type="checkbox" id="scope-problem-only"> 問題のあるScopeだけ表示</label></div>'
    + '<div id="scope-list">' + details + "</div></section>";
}

function caseExplorer(report: QualityReport): string {
  const rows = report.cases.map(item => {
    const search = [item.id, item.testName, item.job, ...item.guarantees].join(" ").toLowerCase();
    return '<tr data-search="' + h(search) + '" data-observation="' + h(item.observation) + '" data-verified="' + (item.verified ? "true" : "false")
      + '" data-scope="' + h(item.job) + '"><td><code>' + h(item.id) + '</code></td><td class="name">' + h(item.testName)
      + "</td><td><code>" + h(item.job) + "</code></td><td>" + h(item.guarantees.join(", ") || "—") + "</td><td>"
      + badge(observationLabels[item.observation]) + "</td><td>" + (item.verified ? badge({icon: "✅", text: "確認済み", tone: "ok"}) : badge({icon: "❔", text: "未確認", tone: "warn"}))
      + '</td><td class="sub">' + h(sourceLabels[item.source]) + "</td></tr>";
  });
  const scopeOptions = report.scopes.map(scope => '<option value="' + h(scope.job) + '">' + h(scope.job) + "</option>").join("");
  return '<section aria-labelledby="case-title"><h2 id="case-title">Test Case Explorer</h2>'
    + '<p class="lead">Case ID・Test名・Guarantee IDで検索できます。取得できていないCaseの結果は推測で埋めず「Not Observed」と表示します。</p>'
    + '<div class="controls" role="search">'
    + '<label>検索 <input type="search" id="case-search" placeholder="例: U01-01, I-03, viewer" autocomplete="off"></label>'
    + '<label>状態 <select id="case-state"><option value="">すべて</option><option value="Passed">Passed</option><option value="Failed">Failed</option>'
    + '<option value="Skipped">Skipped</option><option value="Cancelled">Cancelled</option><option value="Todo">Todo</option>'
    + '<option value="Not Observed">Not Observed</option><option value="unverified">未確認（保証確認できていない）</option></select></label>'
    + '<label>Scope <select id="case-scope"><option value="">すべて</option>' + scopeOptions + "</select></label>"
    + '<output id="case-count" aria-live="polite">' + h(report.cases.length) + " 件を表示</output></div>"
    + tableWrap("必須項目の一覧", ["Case", "Test名", "Scope", "Guarantee", "観測", "保証", "出どころ"], rows, ' id="case-table"')
    + "</section>";
}

function historySection(history: HistoryAnalysis | undefined): string {
  if (!history) {
    return '<section aria-labelledby="history-title"><h2 id="history-title">Historical Analysis</h2>'
      + '<p class="lead">このReportは単一Runの結果です。履歴の分析は、公開用Snapshotの履歴（docs/evidence/phase5/）で行っています。</p></section>';
  }
  const rows = history.entries.map(entry =>
    '<tr><td class="nowrap">' + h((entry.runStartedAt ?? "—").replace("T", " ")) + '</td><td class="nowrap">' + h(entry.runId) + " / " + h(entry.attempt) + "</td><td><code>" + h(shortSha(entry.commit))
    + "</code></td><td>" + h(entry.event ?? "—") + "</td><td>" + badge(gateLabels[entry.decision]) + "</td><td>" + (entry.primaryCode ? "<code>" + h(entry.primaryCode) + "</code>" : "—")
    + '</td><td class="num">' + h(entry.verifiedItems) + " / " + h(entry.requiredItems) + '</td><td class="num">' + h(entry.evidenceValid) + " / " + h(entry.scopeCount)
    + "</td><td>" + (entry.missingArtifacts.length ? entry.missingArtifacts.map(job => "<code>" + h(job) + "</code>").join(" ") : "—") + "</td></tr>");
  const classes = Object.entries(history.failureClassCounts).map(([name, count]) => "<li>" + h(name) + ": " + h(count ?? 0) + " Run</li>").join("") || "<li>なし</li>";
  const durations = Object.entries(history.scopeTestDuration).map(([job, value]) =>
    "<tr><td><code>" + h(job) + '</code></td><td class="num">' + h(value.runs) + "</td><td>" + h(formatDuration(value.minMs)) + " – " + h(formatDuration(value.maxMs)) + "</td></tr>");
  const variation = history.caseVariation;
  return '<section aria-labelledby="history-title"><h2 id="history-title">Historical Analysis</h2>'
    + '<p class="lead">各行はそのRunのCommitとPlan（当時のManifest）に対する結果です。過去の結果を現在の保証として扱いません。</p>'
    + tableWrap("Run履歴", ["Run開始", "Run / Attempt", "Commit", "Event", "Gate", "最初の問題", "保証確認", "Evidence Valid", "Artifact欠落（実行済みJob）"], rows)
    + '<div class="two-col"><div><h3>Failure Classの発生（Run数）</h3><ul class="plain">' + classes + "</ul>"
    + "<p>実行済みJobのArtifactを観測できなかったRun: " + h(history.runsWithMissingEvidence) + "</p>"
    + "<p>再実行（Attempt 2以上）: " + (history.reruns.length ? history.reruns.map(item => h(item.runId) + "（Attempt " + h(item.attempts.join(", ")) + "）").join("、") : "なし") + "</p>"
    + "<p>必須件数の変化: " + (history.requiredItemChanges.length ? history.requiredItemChanges.map(item => h(item.from) + " → " + h(item.to) + "（Run " + h(item.runId) + "）").join("、") : "なし") + "</p></div>"
    + "<div><h3>Scope別 Test Runner時間</h3>" + tableWrap("Scope別 Test Runner時間", ["Scope", "Run数", "範囲"], durations) + "</div></div>"
    + "<h3>同一Caseの結果変動（Flaky候補）</h3><p>" + (variation.analyzable ? "" : '<span class="badge tone-muted"><span aria-hidden="true">➖</span> 分析不能</span> ') + h(variation.reason) + "</p>"
    + (variation.candidates.length ? '<ul class="plain">' + variation.candidates.map(item => "<li><code>" + h(item.caseId) + "</code> @ <code>" + h(shortSha(item.commit)) + "</code>: " + h(item.outcomes.join(" / ")) + "</li>").join("") + "</ul>" : "")
    + "</section>";
}

function legend(): string {
  const rows = [
    ["Gate Decision", stateDefinitions.gate, Object.values(gateLabels)],
    ["Job Execution", stateDefinitions.job, Object.values(jobLabels)],
    ["Evidence Validation", stateDefinitions.evidence, Object.values(evidenceLabels)],
    ["Case Observation", stateDefinitions.observation, Object.values(observationLabels)],
    ["Guarantee State", stateDefinitions.guarantee, Object.values(guaranteeLabels)],
  ].map(([name, meaning, labels]) => "<div><dt>" + h(name as string) + "</dt><dd>" + h(meaning as string) + '<div class="badges">'
    + (labels as Label[]).map(value => badge(value)).join(" ") + "</div></dd></div>").join("");
  return '<section aria-labelledby="legend-title"><h2 id="legend-title">状態の意味と読み方</h2><dl class="legend-list">' + rows
    + "<div><dt>Merge State</dt><dd>" + h(stateDefinitions.merge) + "</dd></div></dl></section>";
}

// ---------------------------------------------------------------------------
// スクリプト（検索・絞り込みだけ）。データはDOMの data-* 属性から読み、textContent だけを書き換える。
// ---------------------------------------------------------------------------

export const dashboardScript = `(() => {
  "use strict";
  const search = document.getElementById("case-search");
  const state = document.getElementById("case-state");
  const scope = document.getElementById("case-scope");
  const count = document.getElementById("case-count");
  const rows = Array.from(document.querySelectorAll("#case-table tbody tr"));
  function applyCaseFilter() {
    const query = search.value.trim().toLowerCase();
    let shown = 0;
    for (const row of rows) {
      const matchesQuery = query === "" || row.dataset.search.includes(query);
      const matchesState = state.value === ""
        || (state.value === "unverified" ? row.dataset.verified === "false" : row.dataset.observation === state.value);
      const matchesScope = scope.value === "" || row.dataset.scope === scope.value;
      const visible = matchesQuery && matchesState && matchesScope;
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    count.textContent = shown + " 件を表示";
  }
  search.addEventListener("input", applyCaseFilter);
  state.addEventListener("change", applyCaseFilter);
  scope.addEventListener("change", applyCaseFilter);
  const problemOnly = document.getElementById("scope-problem-only");
  problemOnly.addEventListener("change", () => {
    for (const item of document.querySelectorAll("#scope-list details.scope")) {
      item.hidden = problemOnly.checked && item.dataset.problem !== "true";
    }
  });
})();`;

const scriptHash = "sha256-" + createHash("sha256").update(dashboardScript).digest("base64");

const styles = `
:root{color-scheme:light;--surface:#fcfcfb;--panel:#ffffff;--ink:#0b0b0b;--ink-2:#52514e;--line:#e1e0d9;--axis:#c3c2b7;
--ok:#0ca30c;--ok-ink:#006300;--bad:#d03b3b;--bad-ink:#a32020;--warn:#fab219;--warn-ink:#7a5200;--muted:#8a8984;--track:#e1e0d9;--focus:#2a78d6;--code:#f2f1ec}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--surface:#1a1a19;--panel:#222221;--ink:#f0efec;--ink-2:#c3c2b7;--line:#2c2c2a;--axis:#383835;
--ok:#0ca30c;--ok-ink:#5fd35f;--bad:#d03b3b;--bad-ink:#ff8a8a;--warn:#fab219;--warn-ink:#fab219;--muted:#9a9993;--track:#383835;--focus:#3987e5;--code:#2c2c2a}}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);font:15px/1.6 system-ui,-apple-system,"Segoe UI","Hiragino Sans","Noto Sans JP",sans-serif}
a{color:var(--focus)}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.skip{position:absolute;left:-9999px}.skip:focus{left:1rem;top:1rem;background:var(--panel);padding:.5rem 1rem;z-index:2}
header,main,footer{max-width:1120px;margin:0 auto;padding:0 1.25rem}
header{padding-top:1.5rem}
header h1{font-size:1.15rem;margin:0;color:var(--ink-2);font-weight:600}
.notice{border:1px solid var(--line);background:var(--panel);border-radius:8px;padding:.6rem .9rem;margin:.75rem 0 0;color:var(--ink-2)}
nav ul{display:flex;flex-wrap:wrap;gap:.25rem 1rem;list-style:none;padding:0;margin:.75rem 0 0}
section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:1.25rem 1.25rem 1.5rem;margin:1.25rem 0}
h2{font-size:1.25rem;margin:0 0 .5rem}h3{font-size:1rem;margin:1rem 0 .5rem}
.lead{color:var(--ink-2);margin:.25rem 0 1rem}
.sub{color:var(--ink-2);font-size:.875em}
code{font:0.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--code);padding:.05em .3em;border-radius:4px;overflow-wrap:anywhere}
.overview{border-width:2px}
.overview.tone-ok{border-color:var(--ok)}.overview.tone-bad{border-color:var(--bad)}.overview.tone-warn{border-color:var(--warn)}
.decision{font-size:1.75rem;margin:0}
.headline{font-size:1.05rem;margin:.25rem 0 1rem}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:.75rem;margin:1rem 0}
.tile{border:1px solid var(--line);border-radius:10px;padding:.75rem .9rem}
.tile-title{color:var(--ink-2);font-size:.875rem}
.tile-value{font-size:1.75rem;font-weight:700;font-variant-numeric:tabular-nums}
.tile-value .of{font-size:1rem;font-weight:500;color:var(--ink-2)}
.tile-note{color:var(--ink-2);font-size:.8125rem}
.merge{margin:.5rem 0;color:var(--ink-2)}
dl{margin:0}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.25rem 1rem;margin-top:.75rem;font-size:.875rem}
.meta dt,.fields dt,.failure dt{color:var(--ink-2);font-size:.8125rem}
.meta dd,.fields dd,.failure dd{margin:0 0 .4rem;overflow-wrap:anywhere}
.primary{border:1px solid var(--bad);border-radius:10px;padding:.25rem 1rem 1rem;margin:1rem 0}
.primary-title{margin-top:.75rem;color:var(--bad-ink)}
.failure{border:1px solid var(--line);border-radius:10px;padding:.75rem 1rem;margin:.75rem 0}
.failure-primary{border-color:var(--bad)}
.failure dd code,.fields dd code,.dist-label code,td code,td.nowrap{white-space:nowrap}
.failure h3{margin:0 0 .25rem}.failure .class{font-weight:500;color:var(--ink-2)}
.failure .origin{margin:0 0 .5rem;color:var(--ink-2);font-size:.8125rem}
.failure dl,.fields{display:grid;grid-template-columns:minmax(9rem,max-content) 1fr;gap:.25rem 1rem}
.failure dl>div,.fields>div{display:contents}
.chain ol{margin:.25rem 0 0;padding-left:1.5rem}
.badge{display:inline-flex;align-items:center;gap:.25em;border:1px solid var(--line);border-radius:999px;padding:0 .55em;font-size:.8125rem;white-space:nowrap;font-weight:600}
.badge.tone-ok{color:var(--ok-ink);border-color:var(--ok)}
.badge.tone-bad{color:var(--bad-ink);border-color:var(--bad)}
.badge.tone-warn{color:var(--warn-ink);border-color:var(--warn)}
.badge.tone-muted{color:var(--ink-2)}
.legend{display:flex;flex-wrap:wrap;gap:1rem;color:var(--ink-2);font-size:.875rem;margin-bottom:.5rem}
.key{display:inline-block;width:.9rem;height:.9rem;border-radius:3px;vertical-align:-2px;margin-right:.35rem}
.dist-grid{display:grid;grid-template-columns:1fr 1.4fr;gap:1.5rem}
.dist-row{display:grid;grid-template-columns:minmax(8.5rem,11rem) 1fr 4.5rem;gap:.75rem;align-items:center;margin:.4rem 0}
.dist-label{font-size:.9rem;overflow-wrap:anywhere}
.dist-count{text-align:right;font-variant-numeric:tabular-nums;font-size:.9rem}
.dist-note{color:var(--ink-2);font-size:.8125rem}
.bar{display:flex;gap:2px;height:12px;border-radius:4px;overflow:hidden}
.bar-empty{background:transparent}
.seg{display:block;height:100%}
.seg-ok{background:var(--ok)}.seg-bad{background:var(--bad)}
.seg-rest{background:var(--track);background-image:repeating-linear-gradient(45deg,transparent 0 4px,rgba(127,127,127,.25) 4px 6px)}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:.875rem}
th,td{text-align:left;padding:.45rem .6rem;border-bottom:1px solid var(--line);vertical-align:top}
thead th{position:sticky;top:0;background:var(--panel);color:var(--ink-2);font-weight:600;white-space:nowrap}
td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.name{min-width:16rem;overflow-wrap:anywhere}
tr.state-bad th,tr.state-bad td{background:color-mix(in srgb,var(--bad) 8%,transparent)}
abbr[title]{text-decoration:underline dotted}
.controls{display:flex;flex-wrap:wrap;gap:.75rem 1.25rem;align-items:end;margin:.5rem 0 1rem}
.controls label{display:flex;flex-direction:column;gap:.25rem;font-size:.875rem;color:var(--ink-2)}
.controls label:has(input[type=checkbox]){flex-direction:row;align-items:center;color:var(--ink)}
input[type=search],select{font:inherit;color:var(--ink);background:var(--surface);border:1px solid var(--axis);border-radius:6px;padding:.35rem .5rem;min-width:12rem}
input[type=checkbox]{width:1.1rem;height:1.1rem}
output{font-size:.875rem;color:var(--ink-2)}
details.scope{border:1px solid var(--line);border-radius:10px;padding:.5rem .9rem;margin:.5rem 0}
details.scope[data-problem=true]{border-color:var(--bad)}
details>summary{cursor:pointer;padding:.25rem 0}
details.scope .fields{margin:.5rem 0 .75rem}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem}
ul.plain{padding-left:1.1rem;margin:.25rem 0}
ul.inline{display:flex;flex-wrap:wrap;gap:.25rem 1rem;list-style:none;padding:0;margin:.25rem 0}
.docs{margin:.75rem 0 0;color:var(--ink-2)}
.legend-list>div{margin:.5rem 0}.legend-list dt{font-weight:600}.legend-list dd{margin:0;color:var(--ink-2)}
.badges{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.25rem}
.empty{color:var(--ink-2)}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
footer{color:var(--ink-2);font-size:.8125rem;padding-bottom:2rem}
@media (max-width:760px){
  .dist-grid,.two-col{grid-template-columns:1fr}
  .dist-row{grid-template-columns:1fr 4rem}
  .dist-row .bar,.dist-row .dist-note{grid-column:1 / -1;grid-row:2}
  .failure dl,.fields{grid-template-columns:1fr}
  .decision{font-size:1.4rem}
  section{padding:1rem}
  input[type=search],select{min-width:0;width:100%}
  .controls label{flex:1 1 100%}
  .tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
  .tile{padding:.6rem .7rem}
  .tile-value{font-size:1.4rem}
  header h1{font-size:1rem}
  .notice{font-size:.8125rem;line-height:1.5}
  nav ul{font-size:.875rem;gap:.25rem .75rem}
}
@media (forced-colors:active){.seg-ok,.seg-bad,.seg-rest{forced-color-adjust:none}.badge{border:1px solid CanvasText}}
`;

export function renderHtml(report: QualityReport, options: {history?: HistoryAnalysis; snapshotNote?: string} = {}): string {
  const gate = gateLabels[report.gate.decision];
  const title = "Quality Report — " + gate.text + " — " + shortSha(report.execution.commit);
  const notice = report.source === "snapshot"
    ? '<p class="notice">' + h(options.snapshotNote
      ?? "公開用のSanitized Snapshotです。リアルタイムの品質状態ではありません。対象のCommit・Run・Attemptに対する記録です。") + "</p>"
    : "";
  const sections = report.gate.decision === "PASS"
    ? [overview(report), distribution(report), guaranteeMatrix(report), scopeExplorer(report), caseExplorer(report), failureExplorer(report), historySection(options.history), legend()]
    : [overview(report), failureExplorer(report), guaranteeMatrix(report), scopeExplorer(report), caseExplorer(report), distribution(report), historySection(options.history), legend()];
  return "<!doctype html>\n<html lang=\"ja\"><head><meta charset=\"utf-8\">"
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src '" + scriptHash + "'; img-src 'none'; base-uri 'none'; form-action 'none'\">"
    + '<meta name="referrer" content="no-referrer">'
    + "<title>" + h(title) + "</title><style>" + styles + "</style></head><body>"
    + '<a class="skip" href="#main">本文へ移動</a>'
    + "<header><h1>Quality Architecture Lab — Quality Report</h1>" + notice
    + '<nav aria-label="ページ内"><ul><li><a href="#overview-title">概要</a></li><li><a href="#failure-title">Failure Explorer</a></li>'
    + '<li><a href="#matrix-title">Guarantee Matrix</a></li><li><a href="#scope-title">Scope</a></li><li><a href="#case-title">Test Case</a></li>'
    + '<li><a href="#dist-title">Distribution</a></li><li><a href="#history-title">History</a></li><li><a href="#legend-title">凡例</a></li></ul></nav></header>'
    + '<main id="main">' + sections.join("") + "</main>"
    + "<footer>schema " + h(report.schema) + " v" + h(report.schemaVersion)
    + " · このReportは既存Quality Gateの判定（gate.json）を表示するもので、合否を再判定しません。</footer>"
    + "<script>" + dashboardScript + "</script></body></html>\n";
}
