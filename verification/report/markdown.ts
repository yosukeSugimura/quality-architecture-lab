// Step Summary Formatter: QualityReport → GitHub Actions Step Summary 用のMarkdown。
//
// Step Summary は「概要確認用」。人間の判断順序（問題があるか → どこか → 何が起きたか →
// どの保証に影響するか → 何から調べるか → 根拠）に沿って、上から順に読めるようにする。
// - PASS: 判定と要約だけを先に出し、Scope・Guarantee別の表は折りたたむ。
// - FAIL / 判定未生成: 最初に確認すべき問題を先に出す。正常なScopeの情報は折りたたむ。
//
// GitHub が対応する GFM（見出し・表・<details>/<summary>）だけを使う。JavaScriptや任意のHTMLは使わない。
// 表示する値はすべて escapeMarkdown を通す（Test名などはManifest由来でも、表の構造を壊さないため）。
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
} from "./labels.ts";
import type {Label} from "./labels.ts";
import type {FailureItem, QualityReport, ScopeReport} from "./model.ts";

// Markdown・HTMLとして解釈される文字を無害化し、改行を潰して1行にする。
export function escapeMarkdown(value: string): string {
  return value
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_{}[\]()#+\-.!|~:])/g, "\\$1");
}

const md = escapeMarkdown;
const label = (value: Label) => value.icon + " " + value.text;

function table(headers: string[], rows: string[][]): string {
  return [
    "| " + headers.join(" | ") + " |",
    "| " + headers.map(() => "---").join(" | ") + " |",
    ...rows.map(row => "| " + row.join(" | ") + " |"),
  ].join("\n");
}

function details(summary: string, body: string): string {
  return "<details><summary>" + summary + "</summary>\n\n" + body + "\n\n</details>";
}

// 件数の内訳（0件は省く）。例: "Failure 1 · Skipped 9"
function breakdown(counts: Record<string, number>, exclude: string[] = []): string {
  const parts = Object.entries(counts)
    .filter(([key, value]) => value > 0 && !exclude.includes(key))
    .map(([key, value]) => md(key) + " " + value);
  return parts.length ? "（" + parts.join(" · ") + "）" : "";
}

function scopeRows(scopes: ScopeReport[]): string[][] {
  return scopes.map(scope => [
    "`" + md(scope.job) + "`",
    md(scope.testLayer),
    scope.verified + " / " + scope.required,
    label(jobLabels[scope.jobState]),
    label(evidenceLabels[scope.evidence]),
    sourceLabels[scope.observationSource],
    formatDuration(scope.testDurationMs),
    scope.reasons.map(reason => "`" + md(reason.code) + "`").join(" ") || "—",
  ]);
}

const scopeHeaders = ["Scope", "Test Layer", "保証確認", "Job", "Evidence", "観測", "Test時間", "Gate診断"];

function judgementTable(report: QualityReport): string {
  const {totals} = report;
  const conditional = report.guarantees.filter(item => item.state === "Not Applicable").map(item => md(item.id));
  return table(["判断材料", "状態"], [
    [
      "必須検証（Static " + totals.staticChecks + " + Test Case " + totals.testCases + "）",
      "**" + totals.verifiedItems + " / " + totals.requiredItems + "** 保証確認済み"
        + breakdown(totals.observed, ["Passed"]),
    ],
    ["Evidence Scope", totals.evidenceScopes.Valid + " / " + totals.scopeCount + " Valid" + breakdown(totals.evidenceScopes, ["Valid"])],
    ["Job Execution", totals.jobs.Success + " / " + totals.scopeCount + " Success" + breakdown(totals.jobs, ["Success"])],
    [
      "Guarantee",
      // 分母は対象のGuaranteeだけ。条件付きで対象外（Not Applicable）のものは未確認と混同しないよう別に書く。
      "Verified " + totals.guarantees.Verified + " / " + (report.guarantees.length - totals.guarantees["Not Applicable"])
        + breakdown(totals.guarantees, ["Verified", "Not Applicable"])
        + (conditional.length ? " · 対象外: " + conditional.join(", ") + "（Conditional）" : ""),
    ],
  ]);
}

function executionLine(report: QualityReport): string {
  const {execution, runtime} = report;
  const runUrl = safeLinkUrl(execution.runUrl);
  const run = runUrl ? "[" + md(execution.runId) + "](" + runUrl + ")" : md(execution.runId);
  const parts = [
    "Commit `" + md(shortSha(execution.commit)) + "`",
    "Run " + run,
    "Attempt " + md(execution.attempt),
  ];
  if (execution.event) parts.push("Event " + md(execution.event));
  if (runtime.node) parts.push("Node " + md(runtime.node));
  if (runtime.postgresServerVersion) parts.push("PostgreSQL " + md(runtime.postgresServerVersion));
  return parts.join(" · ");
}

// 対象Scopeを Job状態つきで並べる（Failure が先。例: "`static`（Failure）, `product-unit`（Skipped）"）。
function scopesWithState(report: QualityReport, jobs: string[]): string {
  return jobs.map(job => {
    const state = report.scopes.find(scope => scope.job === job)?.jobState ?? "Unknown";
    return "`" + md(job) + "`（" + md(state) + "）";
  }).join(", ");
}

function failureBlock(report: QualityReport, item: FailureItem, heading: string): string {
  const origin = item.origin === "gate" ? "Gateのコード" : "Reportingの観測（Gateのコードではない）";
  const lines = [
    heading,
    "",
    "**`" + md(item.code) + "`** — " + md(item.failureClass) + "（" + origin + "）",
    "",
    md(item.meaning),
    "",
  ];
  if (item.jobs.length) lines.push("- 対象Scope（Job状態）: " + scopesWithState(report, item.jobs));
  if (item.caseIds.length) lines.push("- 対象Case: " + item.caseIds.map(id => "`" + md(id) + "`").join(", "));
  if (item.observedFailedCases.length) {
    lines.push("- 失敗を観測したCase（診断観測・未検証）: " + item.observedFailedCases.map(id => "`" + md(id) + "`").join(", "));
  }
  lines.push("- 調査開始地点: " + md(item.investigation));
  return lines.join("\n");
}

function guaranteeTable(report: QualityReport, onlyAffected: boolean): string {
  const rows = report.guarantees
    .filter(item => !onlyAffected || item.state !== "Verified" && item.state !== "Not Applicable")
    .map(item => [
      "`" + md(item.id) + "`",
      item.risks.map(md).join(", "),
      item.contracts.map(md).join(", "),
      md(item.primaryLayer),
      item.verified + " / " + item.required,
      label(guaranteeLabels[item.state]),
    ]);
  for (const item of report.nonGuaranteeScopes) {
    if (onlyAffected && item.state === "Verified") continue;
    rows.push(["—", "—", "—", md(item.basis), item.verified + " / " + item.required, label(guaranteeLabels[item.state])]);
  }
  return table(["Guarantee", "Risk", "Contract", "主な層", "保証確認", "状態"], rows);
}

// 未確認の必須項目の一覧。長くなりすぎないよう上限を設け、超過分は件数だけ出す。
function unverifiedCases(report: QualityReport, limit = 60): string {
  const unverified = report.cases.filter(item => !item.verified);
  const rows = unverified.slice(0, limit).map(item => [
    "`" + md(item.id) + "`",
    "`" + md(item.job) + "`",
    md(item.guarantees.join(", ") || "—"),
    label(observationLabels[item.observation]),
    sourceLabels[item.source],
  ]);
  const rest = unverified.length - rows.length;
  return table(["Case", "Scope", "Guarantee", "観測", "出どころ"], rows)
    + (rest > 0 ? "\n\nほか " + rest + " 件（HTML Dashboardで確認できます）" : "");
}

export function renderMarkdown(report: QualityReport, options: {dashboardArtifact?: string} = {}): string {
  const gate = gateLabels[report.gate.decision];
  const out: string[] = [];
  out.push("## " + gate.icon + " Quality Gate: " + gate.text, "", gate.headline, "");

  if (report.gate.decision !== "PASS") {
    // 1. 最初に確認すべきこと
    if (report.failures.primary) out.push(failureBlock(report, report.failures.primary, "### 最初に確認すること"), "");
    if (report.failures.chain) {
      out.push("**観測された経過**", "", ...report.failures.chain.steps.map((step, index) => (index + 1) + ". " + md(step)), "");
    }
  }

  // 2. 判断材料（状態ごとに独立して表示する）
  out.push(judgementTable(report), "", executionLine(report), "");

  if (report.gate.decision === "PASS") {
    out.push("> " + md(report.merge.statement), "");
    out.push(details("Scope別の状態（" + report.scopes.length + " Scope）", table(scopeHeaders, scopeRows(report.scopes))), "");
    out.push(details("Guarantee別の状態（Risk / Contract との対応）", guaranteeTable(report, false)), "");
  } else {
    // 3. 影響を受けるGuarantee（障害かどうかは別の判断）
    const affected = report.guarantees.filter(item => item.state !== "Verified" && item.state !== "Not Applicable");
    if (affected.length || report.nonGuaranteeScopes.some(item => item.state !== "Verified")) {
      out.push(
        "### 確認できていないGuarantee",
        "",
        "Evidenceで確認できなかった保証です。Productの障害を意味するかどうかは、ログとEvidenceを確認して判断してください。",
        "",
        guaranteeTable(report, true),
        "",
      );
    }
    // 4. 問題のあるScope（正常なScopeは折りたたむ）
    const problems = report.scopes.filter(scope => scope.evidence !== "Valid");
    const healthy = report.scopes.filter(scope => scope.evidence === "Valid");
    if (problems.length) out.push("### 問題のあるScope", "", table(scopeHeaders, scopeRows(problems)), "");
    const others = report.failures.items.filter(item => !sameFailure(item, report.failures.primary));
    if (others.length) {
      out.push(details("ほかの問題（" + others.length + " 件）", others.map(item => failureBlock(report, item, "")).join("\n\n")), "");
    }
    if (healthy.length) {
      out.push(details("検証済みのScope（" + healthy.length + " Scope）", table(scopeHeaders, scopeRows(healthy))), "");
    }
    out.push(details("未確認の必須項目（" + report.totals.unverifiedItems + " 件）", unverifiedCases(report)), "");
    out.push("> " + md(report.merge.statement), "");
  }

  out.push(
    "診断観測（未検証）は、Gateが検証しなかったScopeの出力を調査用に読んだ参考情報です。保証確認済みには数えません。",
    "",
  );
  if (options.dashboardArtifact) {
    out.push("詳細（Case検索・Traceability・Failure Explorer）: Artifact `" + md(options.dashboardArtifact) + "` の `dashboard.html` をダウンロードしてブラウザで開いてください。", "");
  }
  return out.join("\n");
}
