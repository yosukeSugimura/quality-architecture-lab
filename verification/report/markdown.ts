// Step Summary Formatter: QualityReport → GitHub Actions の Job Summary 用Markdown。
//
// Phase 5.1: GitHub Actions の Run を開くだけで、日常の品質確認と失敗時の初期調査を終えられるようにする。
// HTML Dashboard は詳細な検索・絞り込み用の補助とする。
//
// 人間の判断順序に合わせて、上から次の順に並べる（Progressive Disclosure）。
//   1. Quality Overview      判定と4つの状態（常に表示）
//   2. 最初に確認すること     FAIL / 判定未生成のときだけ
//   3. 観測された経過         因果をEvidenceから言えるときだけ
//   4. Scope別の検証状態      常に表示（FAILでは問題のあるScopeが先）
//   5. Failure Diagnostics   FAIL のときだけ（開いた状態）
//   6. Guarantee Matrix      折りたたみ（確認できていないGuaranteeがあれば開く）
//   7. Test Layer Distribution 折りたたみ
//   8. 個別の検証結果         折りたたみ（問題のあるScopeだけ開く）
//   9. Evidence Details      折りたたみ
//  10. 詳細レポート          常に表示（Artifactの保存結果は、保存後の別stepが追記する）
//
// このファイルが担当するのは「並べ方と書き方」だけ。合否・集計・Guarantee状態・Failure分類・因果は
// build.ts が作った QualityReport の値をそのまま使い、ここで数え直したり新しいコードを作ったりしない。
//
// 文字列の扱い（Trust Boundary）:
// - 表のセルなどMarkdownの文脈に出す値は escapeMarkdown を通す。
// - <summary> の中はHTMLの文脈（GitHubはこの行をHTMLとして扱い、Markdownを解釈しない）なので、
//   escapeHtmlText を通す。Markdown用のバックスラッシュエスケープを使うと、記号がそのまま表示されてしまう。
// - リンクは safeLinkUrl を通った GitHub の https URL だけ。
// - GitHub の上限（1 step あたり 1MiB）を超えないよう、出力の大きさを予算内に収める。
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
} from "./labels.ts";
import type {Label} from "./labels.ts";
import type {CaseReport, FailureItem, QualityReport, ScopeReport} from "./model.ts";

// GitHub の Job Summary は 1 step あたり 1MiB まで。余裕を残して、この値を既定の上限にする。
export const defaultSummaryBudgetBytes = 900 * 1024;

// Test名などの1つの値として表示する最大文字数。長すぎる名前で表が読めなくなるのを防ぐ。
const maxValueLength = 160;

// ---------------------------------------------------------------------------
// Escape
// ---------------------------------------------------------------------------

// Markdownの文脈: Markdown・HTMLとして解釈される文字を無害化し、改行を潰して1行にする。
export function escapeMarkdown(value: string): string {
  return value
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_{}[\]()#+\-.!|~:])/g, "\\$1");
}

// HTMLの文脈（<summary> の中）: HTMLとして解釈される文字だけを無害化し、改行を潰す。
export function escapeHtmlText(value: string): string {
  return value
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const md = escapeMarkdown;

// 長い値は切り詰めてから escape する（escape 後に切ると、エンティティの途中で切れる）。
function mdValue(value: string): string {
  const shortened = value.length > maxValueLength ? value.slice(0, maxValueLength - 1) + "…" : value;
  return md(shortened);
}

// コードスパン（`...`）の中ではバックスラッシュエスケープが効かず、そのまま表示される（GFMの仕様）。
// そのため escapeMarkdown は使わない。内容は文字どおり表示され、HTMLとしても解釈されないので、
// 処理が必要なのは次の3つだけ: 改行（1行にする）、バッククォート（スパンを閉じさせない）、
// 縦棒（表のセルを分けさせない。GFMの表では \| がコードスパン内でも縦棒として表示される）。
function code(value: string): string {
  const literal = value
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/`/g, "'")
    .replace(/\|/g, "\\|");
  return "`" + (literal.trim() ? literal : "—") + "`";
}
const label = (value: Label) => value.icon + " " + value.text;

// ---------------------------------------------------------------------------
// Markdownの部品
// ---------------------------------------------------------------------------

function table(headers: string[], rows: string[][]): string {
  return [
    "| " + headers.join(" | ") + " |",
    "| " + headers.map(() => "---").join(" | ") + " |",
    ...rows.map(row => "| " + row.join(" | ") + " |"),
  ].join("\n");
}

// summaryHtml は呼び出し側で escapeHtmlText 済みのHTML断片。本文の前後に空行を入れる
// （空行がないと、GitHubは中のMarkdownを表として解釈しない）。
function details(summaryHtml: string, body: string, open = false): string {
  return "<details" + (open ? " open" : "") + "><summary>" + summaryHtml + "</summary>\n\n" + body + "\n\n</details>";
}

const summaryText = (text: string) => "<strong>" + escapeHtmlText(text) + "</strong>";

// 件数の内訳（0件は省く）。例: "（Failure 1 · Skipped 9）"
function breakdown(counts: Record<string, number>, exclude: string[] = []): string {
  const parts = Object.entries(counts)
    .filter(([key, value]) => value > 0 && !exclude.includes(key))
    .map(([key, value]) => md(key) + " " + value);
  return parts.length ? "（" + parts.join(" · ") + "）" : "";
}

const isProblem = (scope: ScopeReport) => scope.evidence !== "Valid";
const applicableGuarantees = (report: QualityReport) => report.guarantees.filter(item => item.state !== "Not Applicable");

// ---------------------------------------------------------------------------
// 1. Quality Overview
// ---------------------------------------------------------------------------

function overview(report: QualityReport): string {
  const {totals} = report;
  const gate = gateLabels[report.gate.decision];
  const applicable = applicableGuarantees(report).length;
  const conditional = report.guarantees.filter(item => item.state === "Not Applicable").map(item => md(item.id));

  const lines = ["# " + gate.icon + " Quality Gate: " + gate.text, "", gate.headline, ""];
  lines.push(verificationBar(report), "");
  const results = executionResults(report);
  if (results) lines.push(results, "");
  lines.push(table(["必須検証（保証確認済み）", "Evidence", "Guarantee", "Job"], [[
    "**" + totals.verifiedItems + " / " + totals.requiredItems + "**",
    totals.evidenceScopes.Valid + " / " + totals.scopeCount + " Valid",
    totals.guarantees.Verified + " / " + applicable + " Verified",
    totals.jobs.Success + " / " + totals.scopeCount + " Success",
  ]]));
  lines.push("");

  // 問題があるときだけ、内訳を1行ずつ出す（正常時は表だけで十分）。
  // 「観測された結果」と「保証確認済み」は別の数として書く（診断観測の Passed は保証確認済みではない）。
  if (report.gate.decision !== "PASS") {
    const inner = (counts: Record<string, number>, exclude: string[]) => breakdown(counts, exclude).replace(/^（|）$/g, "");
    const notes = [
      "- 必須項目: 保証確認済み " + totals.verifiedItems + " 件 / 未確認 " + totals.unverifiedItems + " 件。"
        + "Caseの観測: " + inner(totals.observed, []) + "（Gateが検証していないScopeの観測を含む）",
      "- Evidence: " + (inner(totals.evidenceScopes, ["Valid"]) || "すべて Valid"),
      "- Guarantee: " + (inner(totals.guarantees, ["Verified", "Not Applicable"]) || "すべて Verified"),
      "- Job: " + (inner(totals.jobs, ["Success"]) || "すべて Success"),
    ];
    lines.push(...notes, "");
  }
  if (conditional.length) {
    lines.push("対象外: " + conditional.join(", ") + "（Conditional。Guaranteeの分母に含めていません）", "");
  }
  lines.push(md(report.merge.statement), "");
  lines.push(executionLine(report), "");
  return lines.join("\n");
}

// 保証確認の視覚的な目安（10マス）。🟩 保証確認済み・🟥 失敗を観測・⬜ 未確認。色だけに頼らないよう、
// 必ず件数と凡例を同じ行に書く。マスの数は表示のための丸めで、件数は QualityReport の値をそのまま書く。
function verificationBar(report: QualityReport): string {
  const {totals} = report;
  const total = totals.requiredItems;
  const failed = totals.observed.Failed + totals.observed.Cancelled;
  // 保証確認済み・失敗を観測・それ以外の未確認、の3つに10マスを配る（失敗を観測したCaseは保証確認済みにならない）。
  const [green, red, white] = allocateCells([totals.verifiedItems, failed, Math.max(0, total - totals.verifiedItems - failed)], 10);
  const bar = "🟩".repeat(green) + "🟥".repeat(red) + "⬜".repeat(white);
  return bar + " **" + totals.verifiedItems + " / " + total + "** 保証確認済み"
    + (failed ? " · 失敗を観測 " + failed : "") + "（🟩 保証確認済み・🟥 失敗を観測・⬜ 未確認）";
}

// 件数を cells マスに配る（最大剰余法）。0件でない区分には必ず1マス以上を配り、少数の失敗や未確認が
// 丸めで見えなくならないようにする。表示のための丸めで、件数そのものは横に書く。
export function allocateCells(counts: number[], cells: number): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return counts.map((_, index) => index === counts.length - 1 ? cells : 0);
  const exact = counts.map(count => count / total * cells);
  const result = exact.map((value, index) => counts[index] > 0 ? Math.max(1, Math.floor(value)) : 0);
  // 合計が cells になるまで、剰余の大きい区分に足す（または、最も多い区分から引く）。
  while (result.reduce((sum, value) => sum + value, 0) < cells) {
    const index = exact.map((value, k) => ({k, remainder: counts[k] > 0 ? value - result[k] : -Infinity}))
      .sort((left, right) => right.remainder - left.remainder)[0].k;
    result[index] += 1;
  }
  while (result.reduce((sum, value) => sum + value, 0) > cells) {
    const index = result.map((value, k) => ({k, value})).filter(item => item.value > 1)
      .sort((left, right) => right.value - left.value)[0].k;
    result[index] -= 1;
  }
  return result;
}

// Test Runner から観測した実行結果（Test Case と Static check を分ける）。保証確認済みとは別の数。
// Phase 5.2 より前のSnapshotには分けた集計がないため、その場合は表を出さない（推測で数えない）。
function executionResults(report: QualityReport): string {
  const cases = report.totals.testCaseObserved;
  const checks = report.totals.staticCheckObserved;
  if (!cases || !checks) return "";
  const states = ["Passed", "Failed", "Skipped", "Cancelled", "Todo", "Not Observed"] as const;
  const header = ["Test Case", ...states.map(state => observationLabels[state].icon + " " + state), "Static Check"];
  // Gateが検証した成功だけに ✅ を付ける。診断観測（Gate未検証）だけの成功は「Passed N / M（未検証）」と書く。
  const staticVerified = report.cases.filter(item => item.kind === "check").every(item => item.verified);
  const staticResult = checks.Passed === report.totals.staticChecks
    ? (staticVerified
      ? "✅ " + checks.Passed + " / " + report.totals.staticChecks + " Passed"
      : "Passed " + checks.Passed + " / " + report.totals.staticChecks + "（未検証）")
    : states.filter(state => checks[state] > 0).map(state => observationLabels[state].icon + " " + state + " " + checks[state]).join(" · ");
  return table(header, [[String(report.totals.testCases), ...states.map(state => String(cases[state])), staticResult]])
    + "\n\nTest Case と Static Check の数は Test Runner の出力から観測した結果です（Gateが検証していないScopeの観測を含む場合があります）。"
    + "保証確認済みの件数とは別に数えています。";
}

function executionLine(report: QualityReport): string {
  const {execution} = report;
  const runUrl = safeLinkUrl(execution.runUrl);
  const run = runUrl ? "[" + md(execution.runId) + "](" + runUrl + ")" : md(execution.runId);
  const parts = ["Commit " + code(shortSha(execution.commit)), "Run " + run, "Attempt " + md(execution.attempt)];
  if (execution.event) parts.push(md(execution.event));
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// 2–3. 最初に確認すること / 観測された経過
// ---------------------------------------------------------------------------

// 対象Scopeを Job状態つきで並べる（build.ts が Failure を先に並べている）。
function scopesWithState(report: QualityReport, jobs: string[]): string {
  return jobs.map(job => {
    const scope = report.scopes.find(entry => entry.job === job);
    return code(job) + "（Job " + md(scope?.jobState ?? "Unknown") + " · Evidence " + md(scope?.evidence ?? "Unverified") + "）";
  }).join(", ");
}

// Case ID の一覧を、Test名つきで上限まで並べる（Test名はManifest由来。長い名前は切り詰める）。
function caseList(report: QualityReport, ids: string[], limit = 10): string {
  const names = new Map(report.cases.map(item => [item.id, item.testName]));
  const shown = ids.slice(0, limit).map(id => code(id) + (names.has(id) ? " " + mdValue(names.get(id)!) : ""));
  return shown.join(", ") + (ids.length > limit ? " ほか " + (ids.length - limit) + " 件" : "");
}

function failureBlock(report: QualityReport, item: FailureItem): string {
  const origin = item.origin === "gate" ? "Gateのコード" : "Reportingの観測（Gateのコードではない）";
  const lines = [
    "**" + code(item.code) + "** — " + md(item.failureClass) + "（" + origin + "）",
    "",
    md(item.meaning),
    "",
  ];
  if (item.jobs.length) lines.push("- 対象Scope（Job状態）: " + scopesWithState(report, item.jobs));
  if (item.caseIds.length) lines.push("- 対象Case: " + item.caseIds.map(code).join(", "));
  if (item.observedFailedCases.length) {
    lines.push("- 失敗を観測したCase（診断観測・未検証）: " + caseList(report, item.observedFailedCases));
  }
  if (item.notObservedCases?.length) {
    lines.push("- 観測できなかったCase: " + item.notObservedCases.length + " 件（" + caseList(report, item.notObservedCases, 5) + "）");
  }
  if (item.affectedGuarantees.length) lines.push("- 確認できなくなるGuarantee: " + item.affectedGuarantees.map(code).join(", "));
  if (item.affectedRisks?.length || item.affectedContracts?.length) {
    lines.push("- 関係するRisk / Contract: " + [...(item.affectedRisks ?? []), ...(item.affectedContracts ?? [])].map(code).join(", ")
      + "（失敗の観測であり、Contract違反の確定ではありません）");
  }
  lines.push("- 調査開始地点: " + md(item.investigation));
  return lines.join("\n");
}

function firstAction(report: QualityReport): string {
  const primary = report.failures.primary;
  if (report.gate.decision === "PASS" || !primary) return "";
  return "## 最初に確認すること\n\n" + failureBlock(report, primary) + "\n";
}

function timeline(report: QualityReport): string {
  const chain = report.failures.chain;
  if (!chain) return "";
  const steps = chain.steps.map((step, index) => (index + 1) + ". " + md(step));
  return "## 観測された経過\n\n" + steps.join("\n")
    + "\n\nGitHub Actions上で観測した事実を順に並べています。依存関係をEvidenceで確認できない場合は表示しません。\n";
}

// ---------------------------------------------------------------------------
// 4. Scope別の検証状態
// ---------------------------------------------------------------------------

// Scopeの実行結果（観測）を記号と件数で短く書く。Gateが検証していない観測には「（未検証）」を付ける。
// 例: "✅ 24" / "❌ 1 · ✅ 23（未検証）" / "❔ 15"
function scopeResult(scope: ScopeReport): string {
  const order = ["Failed", "Cancelled", "Not Observed", "Skipped", "Todo", "Passed"] as const;
  // Gateが検証していない観測の成功には ✅ を付けない（Caseの行と同じ規則。保証確認済みと見間違えないため）。
  const diagnostic = scope.observationSource === "diagnostic";
  const parts = order
    .filter(state => scope.observed[state] > 0)
    .map(state => (diagnostic && state === "Passed" ? "Passed" : observationLabels[state].icon) + " " + scope.observed[state]);
  return (parts.join(" · ") || "—") + (diagnostic ? "（未検証）" : "");
}

function verificationSummary(report: QualityReport): string {
  const failing = report.gate.decision !== "PASS";
  // FAILでは問題のあるScopeを先に並べる（並び替えだけで、値は変えない）。
  const ordered = failing
    ? [...report.scopes.filter(isProblem), ...report.scopes.filter(scope => !isProblem(scope))]
    : report.scopes;
  const headers = ["Scope", "Test Layer", "必須", "保証確認", "実行結果", "Job", "Evidence", "Test時間", ...(failing ? ["Gate診断"] : [])];
  const rows = ordered.map(scope => [
    code(scope.job),
    md(scope.testLayer),
    String(scope.required),
    String(scope.verified),
    scopeResult(scope),
    label(jobLabels[scope.jobState]),
    label(evidenceLabels[scope.evidence]),
    formatDuration(scope.testDurationMs),
    ...(failing ? [scope.reasons.map(reason => code(reason.code)).join(" ") || "—"] : []),
  ]);
  const {totals} = report;
  rows.push([
    "**合計**",
    "",
    "**" + totals.requiredItems + "**",
    "**" + totals.verifiedItems + "**",
    "",
    totals.jobs.Success + " / " + totals.scopeCount + " Success",
    totals.evidenceScopes.Valid + " / " + totals.scopeCount + " Valid",
    "",
    ...(failing ? [""] : []),
  ]);
  return "## Scope別の検証状態\n\n" + table(headers, rows) + "\n";
}

// ---------------------------------------------------------------------------
// 5. Failure Diagnostics（FAILのときだけ）
// ---------------------------------------------------------------------------

function failureDiagnostics(report: QualityReport): string {
  if (report.gate.decision === "PASS") return "";
  const others = report.failures.items.filter(item => !sameFailure(item, report.failures.primary));
  const parts: string[] = [];
  if (others.length) parts.push("**ほかの問題**\n\n" + others.map(item => failureBlock(report, item)).join("\n\n"));
  if (report.gate.reasons.length) {
    const rows = report.gate.reasons.map(reason => [
      code(reason.code),
      reason.job ? code(reason.job) : "—",
      reason.caseId ? code(reason.caseId) : "—",
      reason.guarantees?.length ? reason.guarantees.map(code).join(", ") : "—",
    ]);
    parts.push("**Gateの診断（gate.json）**\n\n" + table(["Reason Code", "Scope", "Case", "Guarantee"], rows)
      + (report.gate.omitted ? "\n\nGateが省略した診断: " + report.gate.omitted + " 件" : ""));
  }
  if (report.gate.decision === "UNAVAILABLE" && report.gate.unavailableReason) {
    parts.push("判定未生成の理由（Reportingの観測）: " + code(report.gate.unavailableReason));
  }
  if (parts.length === 0) return "";
  const summary = "Failure Diagnostics — ほかの問題 " + others.length + " 件 · Gateの診断 " + report.gate.reasons.length + " 件";
  return details(summaryText(summary), parts.join("\n\n"), true) + "\n";
}

// ---------------------------------------------------------------------------
// 6. Guarantee Matrix
// ---------------------------------------------------------------------------

function guaranteeMatrix(report: QualityReport): string {
  // 確認できていないGuaranteeを先に、対象外（Conditional）を最後に並べる。
  const rank = (state: string) => state === "Violation Observed" ? 0 : state === "Unverified" ? 1 : state === "Verified" ? 2 : 3;
  const ordered = [...report.guarantees].sort((left, right) => rank(left.state) - rank(right.state));
  const rows = ordered.map(item => [
    code(item.id),
    item.risks.map(md).join(", "),
    item.contracts.map(md).join(", "),
    md(item.primaryLayer),
    item.testLayers.length ? item.testLayers.map(md).join(", ") : "—",
    item.state === "Not Applicable" ? "—" : item.verified + " / " + item.required,
    label(guaranteeLabels[item.state]) + (item.conditional ? "（Conditional）" : ""),
  ]);
  for (const item of report.nonGuaranteeScopes) {
    rows.push(["—", "—", "—", md(item.basis), code(item.job), item.verified + " / " + item.required, label(guaranteeLabels[item.state])]);
  }
  const affected = report.guarantees.some(item => item.state === "Violation Observed" || item.state === "Unverified")
    || report.nonGuaranteeScopes.some(item => item.state !== "Verified");
  const applicable = applicableGuarantees(report).length;
  const mapping = safeLinkUrl(report.traceability.documents["Guarantee mapping"]);
  const notes = [
    "Guarantee別の件数は合計しません（1つのCaseが複数のGuaranteeに対応するため）。対象外（Conditional）は分母に含めません。",
    "Violation Observed は失敗を観測したという意味で、Product Contract違反かTest・基盤の問題かは判定していません。",
    ...(mapping ? ["定義: [Guarantee mapping](" + mapping + ")（このRunのCommitに固定）"] : []),
  ];
  const summary = "Guarantee Matrix — " + report.totals.guarantees.Verified + " / " + applicable + " Verified";
  return details(summaryText(summary),
    table(["Guarantee", "Risk", "Contract", "主な層（資料）", "Test Layer", "保証確認", "状態"], rows) + "\n\n" + notes.join("\n\n"),
    affected) + "\n";
}

// ---------------------------------------------------------------------------
// 7. Test Layer Distribution
// ---------------------------------------------------------------------------

function layerDistribution(report: QualityReport): string {
  const rows = report.layers.map(layer => layer.conditional
    ? [md(layer.testLayer), "—", "—", "Conditional / Not Applicable（必須Scopeなし）"]
    : [md(layer.testLayer), String(layer.required), String(layer.verified), layer.scopes.map(code).join(", ")]);
  const summary = "Test Layer Distribution — " + report.layers.filter(layer => !layer.conditional)
    .map(layer => layer.testLayer + " " + layer.verified + "/" + layer.required).join(" · ");
  return details(summaryText(summary),
    table(["Test Layer", "必須", "保証確認", "Scope"], rows) + "\n\n件数の比率は品質スコアではありません。") + "\n";
}

// ---------------------------------------------------------------------------
// 8. 個別の検証結果（Scopeごとに折りたたむ）
// ---------------------------------------------------------------------------

type CaseMode = "all" | "unverified" | "none";

// 問題のある順（失敗・cancel → 観測なし → skip/todo → 成功）。build.ts の値は変えず、並べ替えだけ。
const observationRank: Record<CaseReport["observation"], number> = {
  "Failed": 0, "Cancelled": 1, "Not Observed": 2, "Skipped": 3, "Todo": 4, "Passed": 5,
};

function caseRow(item: CaseReport): string[] {
  // 診断観測の成功には ✅ を付けない（保証確認済みと見間違えないため）。失敗・cancel などは記号を残す。
  const observation = observationLabels[item.observation];
  const observed = item.source === "diagnostic"
    ? (observation.tone === "ok" ? observation.text : label(observation)) + "（診断・未検証）"
    : label(observation);
  return [
    code(item.id),
    mdValue(item.testName),
    item.guarantees.length ? item.guarantees.map(code).join(", ") : "—",
    observed,
    item.verified ? "✅ 確認済み" : "❔ 未確認",
  ];
}

// 個別の結果を最初から開くのは、失敗・cancelを観測したScopeだけ。skipされたScopeや
// Artifact欠落で全体が拒否されたScopeは、Case単位で見ても新しい手がかりがないため閉じておく。
const hasObservedFailure = (scope: ScopeReport) => scope.observed.Failed + scope.observed.Cancelled > 0;

function caseResults(report: QualityReport, mode: CaseMode): string {
  const failing = report.gate.decision !== "PASS";
  const blocks: string[] = [];
  let omitted = 0;
  for (const scope of report.scopes) {
    const all = report.cases.filter(item => item.job === scope.job);
    const sorted = failing ? [...all].sort((left, right) => observationRank[left.observation] - observationRank[right.observation]) : all;
    const shown = mode === "all" ? sorted : mode === "unverified" ? sorted.filter(item => !item.verified) : [];
    omitted += all.length - shown.length;
    const evidence = evidenceLabels[scope.evidence];
    const summary = "<code>" + escapeHtmlText(scope.job) + "</code> — " + scope.verified + " / " + scope.required + " 保証確認済み · "
      + escapeHtmlText("Evidence " + evidence.text);
    const headers = ["Case", "Test名", "Guarantee", "観測", "保証"];
    let body: string;
    if (shown.length === 0) {
      body = "表示する項目はありません（" + (mode === "none" ? "サイズ上限のため省略" : "すべて保証確認済み") + "）。";
    } else if (failing && hasObservedFailure(scope)) {
      // 失敗・cancelを観測したCaseだけを先に見せ、残りは閉じた入れ子にする。
      const failed = shown.filter(item => item.observation === "Failed" || item.observation === "Cancelled");
      const rest = shown.filter(item => !failed.includes(item));
      body = table(headers, failed.map(caseRow))
        + (rest.length ? "\n\n" + details(escapeHtmlText("ほかの " + rest.length + " 件"), table(headers, rest.map(caseRow))) : "");
    } else {
      body = table(headers, shown.map(caseRow));
    }
    blocks.push(details(summary, body, failing && hasObservedFailure(scope)));
  }
  const header = "<strong>" + escapeHtmlText("個別の検証結果 — " + report.totals.requiredItems + " 件（Scope別）") + "</strong>";
  const notice = omitted > 0
    ? "\n\nSummaryの大きさの上限（GitHubは1 stepあたり1MiB）のため、" + omitted + " 件の表示を省略しました。"
      + "完全な一覧は下の「詳細レポート」のArtifact（quality-report.json / dashboard.html）にあります。"
    : "";
  const legend = "「診断・未検証」は、Gateが検証しなかったScopeの出力を調査用に読んだ参考情報です。観測された成功と保証確認済みは別に数えます。";
  return details(header, blocks.join("\n\n") + "\n\n" + legend + notice, failing && report.scopes.some(hasObservedFailure)) + "\n";
}

// ---------------------------------------------------------------------------
// 9. Evidence Details
// ---------------------------------------------------------------------------

function evidenceDetails(report: QualityReport): string {
  const {execution, runtime, gate} = report;
  const runUrl = safeLinkUrl(execution.runUrl);
  const context = [
    "- Repository: " + md(execution.repository),
    "- Commit: " + code(execution.commit),
    "- Run / Attempt: " + (runUrl ? "[" + md(execution.runId) + "](" + runUrl + ")" : md(execution.runId)) + " / " + md(execution.attempt),
    ...(execution.event ? ["- Event: " + md(execution.event) + (execution.ref ? " · " + code(execution.ref) : "")] : []),
    "- Gate判定: " + md(gate.decision) + "（gate.json の Commit / Run / Attempt が当該Runと一致したもの" + (gate.decision === "UNAVAILABLE" ? "を取得できませんでした" : "") + "）",
    ...(runtime.node ? ["- Node: " + md(runtime.node)] : []),
    ...(runtime.postgresServerVersion ? ["- PostgreSQL server_version_num: " + md(runtime.postgresServerVersion)] : []),
    ...(runtime.postgresImage ? ["- PostgreSQL Image: " + code(runtime.postgresImage)] : []),
    "- " + (report.source === "ci" ? "Report生成（CI）" : "Snapshot作成") + ": " + md(report.generatedAt),
  ];
  const rows = report.scopes.map(scope => [
    code(scope.job),
    code(scope.manifest),
    label(jobLabels[scope.jobState]),
    label(evidenceLabels[scope.evidence]),
    scope.gateChecks?.length ? scope.gateChecks.map(md).join("、") : "—",
    formatDuration(scope.testDurationMs),
  ]);
  const body = context.join("\n") + "\n\n"
    + table(["Scope", "Manifest", "Job", "Evidence", "Gateが確認する項目", "Test時間"], rows) + "\n\n"
    + "Evidence が Valid のScopeでは、Gateが上の項目をすべて確認済みです。Valid 以外のScopeでは、確認済みとして扱いません。"
    + "Raw Log・TAP・失敗メッセージは表示しません（Jobログで確認してください）。";
  return details(summaryText("Evidence Details — Commit " + shortSha(execution.commit) + " · Run " + execution.runId + " / " + execution.attempt), body) + "\n";
}

// ---------------------------------------------------------------------------
// 10. 詳細レポート
// ---------------------------------------------------------------------------

function detailedReports(report: QualityReport, artifactName: string | undefined, aiContextAvailable = false): string {
  const runUrl = safeLinkUrl(report.execution.runUrl);
  // 保存結果の1行は、保存後の別stepがこのSectionの末尾に追記する。Artifactの行の直後に来るよう、
  // 説明文はリストの前に置く。
  const lines = ["## 詳細レポート", "", "ポートフォリオに掲載しているDashboardは過去のRunのSnapshotで、このRunの結果ではありません。", ""];
  if (runUrl) lines.push("- このRun（Attempt " + md(report.execution.attempt) + "）: [Run " + md(report.execution.runId) + "](" + runUrl + ")");
  for (const [name, url] of Object.entries(report.traceability.documents)) {
    const safe = safeLinkUrl(url);
    if (safe) lines.push("- [" + md(name) + "](" + safe + ")（このRunのCommitに固定）");
  }
  if (artifactName) {
    lines.push(
      "- Report Artifact: " + code(artifactName) + " — " + code("dashboard.html") + "（検索・絞り込み）、"
        + code("quality-report.json") + "（構造化データ）、" + code("summary.md") + "（このSummary）"
        + (aiContextAvailable ? "、" + code("ai-context.json") + "（AI・機械処理向けの調査Context）" : "") + "。保持期間は7日です。",
      "  保存できたかどうかは、GitHub Actions上ではこの直後に表示されます。",
    );
  }
  lines.push("");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 組み立て
// ---------------------------------------------------------------------------

export type MarkdownOptions = {dashboardArtifact?: string; maxBytes?: number; aiContextAvailable?: boolean};

function assemble(report: QualityReport, options: MarkdownOptions, mode: CaseMode): string {
  return [
    overview(report),
    firstAction(report),
    timeline(report),
    verificationSummary(report),
    failureDiagnostics(report),
    guaranteeMatrix(report),
    layerDistribution(report),
    caseResults(report, mode),
    evidenceDetails(report),
    detailedReports(report, options.dashboardArtifact, options.aiContextAvailable),
  ].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------------------
// 大きさの上限を超える場合の縮退（Minimal Summary）
// ---------------------------------------------------------------------------

// Minimal Summary で並べる値の最大件数（Scope数やCase数が多くても大きさが一定以下になるように）。
const minimalListLimit = 10;

const byteLength = (text: string) => Buffer.byteLength(text, "utf8");

function limitedList(values: string[], format: (value: string) => string): string {
  const shown = values.slice(0, minimalListLimit).map(format).join(", ");
  return values.length > minimalListLimit ? shown + " ほか " + (values.length - minimalListLimit) + " 件" : shown;
}

const omittedNotice = "Summaryの大きさの上限（GitHubは1 stepあたり1MiB）を超えるため、Scope別の状態・Guarantee Matrix・"
  + "Test Layer・個別の検証結果・Evidence Detailsの表示を省略しました。完全な内容は下の「詳細レポート」のArtifact"
  + "（quality-report.json / dashboard.html / summary.md）にあります。";

// 判定・必須件数・最初に確認すべき問題・詳細Reportへの参照だけを出す。値は QualityReport から取るだけで、数え直さない。
function minimalSummary(report: QualityReport, options: MarkdownOptions): string {
  const {totals} = report;
  const gate = gateLabels[report.gate.decision];
  const lines = [
    "# " + gate.icon + " Quality Gate: " + gate.text,
    "",
    gate.headline,
    "",
    "- 必須検証（保証確認済み）: **" + totals.verifiedItems + " / " + totals.requiredItems + "**",
    "- Evidence: " + totals.evidenceScopes.Valid + " / " + totals.scopeCount + " Valid",
    "- Guarantee: " + totals.guarantees.Verified + " / " + applicableGuarantees(report).length + " Verified",
    "- Job: " + totals.jobs.Success + " / " + totals.scopeCount + " Success",
    "",
  ];
  const primary = report.failures.primary;
  if (report.gate.decision !== "PASS" && primary) {
    lines.push(
      "## 最初に確認すること",
      "",
      "**" + code(primary.code) + "** — " + md(primary.failureClass),
      "",
      md(primary.meaning),
      "",
    );
    if (primary.jobs.length) lines.push("- 対象Scope: " + limitedList(primary.jobs, code));
    if (primary.observedFailedCases.length) {
      lines.push("- 失敗を観測したCase（診断観測・未検証）: " + limitedList(primary.observedFailedCases, code));
    }
    lines.push("- 調査開始地点: " + md(primary.investigation), "");
  }
  lines.push("> " + omittedNotice, "", md(report.merge.statement), "", executionLine(report), "");
  lines.push(detailedReports(report, options.dashboardArtifact, options.aiContextAvailable));
  return lines.join("\n");
}

// どの段階でも上限を超える場合の最後の手段。固定の文と判定・件数だけで、HTMLや表を含まない。
function emergencySummary(report: QualityReport): string {
  const gate = gateLabels[report.gate.decision];
  return "# " + gate.icon + " Quality Gate: " + gate.text + "\n\n"
    + "必須検証（保証確認済み）: " + report.totals.verifiedItems + " / " + report.totals.requiredItems + "\n\n"
    + "Summaryの大きさの上限のため、詳細の表示を省略しました。Report Artifact（quality-report.json）を確認してください。\n";
}

// 予算以内になるよう、行の途中や文字の途中で切らずに末尾を落とす（emergencySummary にだけ使う。HTMLや表を含まないため安全）。
function truncateToBudget(text: string, budget: number): string {
  let result = text;
  while (byteLength(result) > budget && result.includes("\n")) result = result.slice(0, result.lastIndexOf("\n", result.length - 2) + 1);
  while (byteLength(result) > budget && result.length > 0) result = result.slice(0, -1);
  return result;
}

// 大きさが上限を超える場合は、次の順に縮退する。どの段階でも、判定はGateの判定（QualityReport）のまま変えない。
//   1. 通常の表示で、個別の検証結果を「全件」→「未確認だけ」→「省略」の順に減らす。
//   2. それでも超える場合は Minimal Summary（判定・必須件数・最初に確認すること・詳細Reportへの参照）。
//   3. Minimal Summary も超える場合は、固定の最小表示。最後は予算以内に切り詰める。
// 戻り値は必ず予算以内になる。
export function renderMarkdown(report: QualityReport, options: MarkdownOptions = {}): string {
  const budget = options.maxBytes ?? defaultSummaryBudgetBytes;
  for (const mode of ["all", "unverified", "none"] as const) {
    const markdown = assemble(report, options, mode);
    if (byteLength(markdown) <= budget) return markdown;
  }
  const minimal = minimalSummary(report, options);
  if (byteLength(minimal) <= budget) return minimal;
  return truncateToBudget(emergencySummary(report), budget);
}

// Report Artifact を保存した後のstepが追記する1行。保存できた場合だけ、当該Runの Artifact URL へリンクする。
// URLは upload-artifact の出力（artifact-url）で、当該Repository・当該Runのものだけを受け付ける。
export function renderArtifactNotice(input: {
  outcome: string;
  url: string | undefined;
  name: string;
  repository: string;
  runId: string;
}): string {
  if (input.outcome !== "success") {
    return "⚠️ Report Artifact " + code(input.name) + " は保存されていません（保存step: " + md(input.outcome || "unknown") + "）。"
      + "Quality Gateの判定と gate-decision Artifact は影響を受けません。\n";
  }
  const expected = "https://github.com/" + input.repository + "/actions/runs/" + input.runId + "/artifacts/";
  const url = input.url ?? "";
  const linkable = url.startsWith(expected) && /^[1-9][0-9]*$/.test(url.slice(expected.length)) && safeLinkUrl(url) === url;
  if (!linkable) {
    return "✅ Report Artifact " + code(input.name) + " を保存しました。RunページのArtifacts一覧から取得してください。\n";
  }
  return "✅ Report Artifact を保存しました: [" + md(input.name) + "](" + url + ")（ダウンロードにはGitHubへのサインインが必要です）\n";
}
