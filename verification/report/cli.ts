// Reporting CLI: quality-gate Job の中で、Gate判定の後に実行する。
//
// 入力（すべて読み取りのみ。Gateの入力・出力を書き換えない）:
// - REPORT_GATE_OUTPUT  : Gateの出力ディレクトリ（gate.json）
// - REPORT_EVIDENCE_DIR : Gateが読んだArtifactのディレクトリ（evidence-<job>-<run>-<attempt>）
// - GATE_NEEDS          : needs の JSON（Jobの実際の結果）
// - GITHUB_*            : 実行Context
// 出力（REPORT_OUTPUT。既存ファイルは上書きしない）:
// - quality-report.json（Structured Evidence Model） / summary.md（Step Summary） / dashboard.html
//
// 失敗時の挙動: 入力の不整合や書き込み失敗では、理由を出さずに固定文字列 QUALITY_REPORT_FAILED を出して
// 非0で終了する。Reportingの失敗は Gate の判定とは独立しており、workflow側で Merge条件にしない
// （continue-on-error）。Step Summary には Gate 自身の summary.md を代わりに出す。
import {lstatSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {loadPlan, currentPlanRules} from "../gate/plan.ts";
import type {PlanRules} from "../gate/plan.ts";
import {tryRenderAiContext} from "./ai-context.ts";
import {buildReport} from "./build.ts";
import type {JobRecord} from "./build.ts";
import {observeScope} from "./evidence.ts";
import type {ScopeObservation} from "./evidence.ts";
import type {HistoryAnalysis} from "./history.ts";
import {renderHtml} from "./html.ts";
import {renderMarkdown} from "./markdown.ts";
import type {ExecutionContext, JobExecutionState, QualityReport} from "./model.ts";
import {parseTraceability, traceDocuments} from "./traceability.ts";

export const reportFiles = {json: "quality-report.json", markdown: "summary.md", html: "dashboard.html", ai: "ai-context.json"} as const;

const needsResultToState: Record<string, JobExecutionState> = {
  success: "Success",
  failure: "Failure",
  skipped: "Skipped",
  cancelled: "Cancelled",
};

// needs（toJSON(needs)）→ Job状態。値が想定外なら Unknown。推測で Success にしない。
export function jobsFromNeeds(raw: string | undefined, jobs: readonly string[]): Record<string, JobRecord> {
  let needs: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) needs = parsed as Record<string, unknown>;
  } catch {
    needs = {};
  }
  return Object.fromEntries(jobs.map(job => {
    const entry = needs[job] as {result?: unknown} | undefined;
    const result = typeof entry?.result === "string" ? entry.result : "";
    return [job, {state: needsResultToState[result] ?? "Unknown"}];
  }));
}

// workflow の jobs.<job>.needs を読む（因果の表示用）。読めなければ undefined（因果を表示しないだけ）。
export function parseJobDependencies(workflow: string): Record<string, string[]> | undefined {
  const dependencies: Record<string, string[]> = {};
  let current: string | undefined;
  let inJobs = false;
  for (const line of workflow.replace(/\r\n/g, "\n").split("\n")) {
    if (line === "jobs:") {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    const job = /^ {2}([a-z0-9-]+):$/.exec(line);
    if (job) {
      current = job[1];
      dependencies[current] = [];
      continue;
    }
    const needs = /^ {4}needs: (?:\[([a-z0-9, -]+)\]|([a-z0-9-]+))$/.exec(line);
    if (needs && current) dependencies[current] = (needs[1] ?? needs[2]).split(",").map(value => value.trim()).filter(Boolean);
  }
  return Object.keys(dependencies).length ? dependencies : undefined;
}

const linkedDocuments: Record<string, string> = {
  "Guarantee mapping": traceDocuments.mapping,
  "Risk analysis": traceDocuments.risks,
  "Product Contract": traceDocuments.productContract,
  "Test strategy": traceDocuments.testStrategy,
  "Reporting contract": "docs/reporting-contract.md",
};

// 設計資料へのリンクは、検証対象のCommitに固定する。そのCommitに存在しない資料へのリンクは作らない
// （例: Phase 4 のCommitには reporting-contract.md がない）。存在確認は readRepositoryFile で行う。
export function documentLinks(execution: ExecutionContext, exists: (path: string) => boolean): Record<string, string> {
  const base = "https://github.com/" + execution.repository + "/blob/" + execution.commit + "/";
  return Object.fromEntries(Object.entries(linkedDocuments)
    .filter(([, path]) => exists(path))
    .map(([name, path]) => [name, base + path]));
}

export function validExecution(execution: ExecutionContext): boolean {
  return /^[a-f0-9]{40}$/.test(execution.commit)
    && /^[1-9][0-9]*$/.test(execution.runId)
    && /^[1-9][0-9]*$/.test(execution.attempt)
    && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(execution.repository);
}

function readOptionalJson(path: string): unknown {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 1024 * 1024) return "unparseable";
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : "unparseable";
  }
}

export type GenerateInput = {
  source: "ci" | "snapshot";
  generatedAt: string;
  execution: ExecutionContext;
  // リポジトリ内のファイル（Plan・設計資料・workflow）を読む関数。CIでは作業ツリー、Snapshotでは当時のcommit。
  readRepositoryFile: (path: string) => Buffer;
  planRules?: PlanRules;
  evidenceDirectory: string;
  gateOutputDirectory: string;
  jobs?: Record<string, JobRecord>;
  needs?: string;
};

// Plan・Traceability・Gate判定・観測を集めて QualityReport を作る（CIとSnapshotで共通）。
export function generateReport(input: GenerateInput): QualityReport {
  if (!validExecution(input.execution)) throw Error("execution");
  const plan = loadPlan(input.readRepositoryFile, input.planRules ?? currentPlanRules);
  const read = (path: string) => input.readRepositoryFile(path).toString("utf8");
  const traceability = parseTraceability({
    mapping: read(traceDocuments.mapping),
    risks: read(traceDocuments.risks),
    productContract: read(traceDocuments.productContract),
    testStrategy: read(traceDocuments.testStrategy),
  });
  let jobDependencies: Record<string, string[]> | undefined;
  try {
    jobDependencies = parseJobDependencies(read(".github/workflows/quality-gate.yml"));
  } catch {
    jobDependencies = undefined;
  }
  const jobNames = plan.map(scope => scope.plan.job);
  const observations: Record<string, ScopeObservation> = {};
  for (const scope of plan) observations[scope.plan.job] = observeScope(input.evidenceDirectory, scope, input.execution);

  return buildReport({
    source: input.source,
    generatedAt: input.generatedAt,
    execution: input.execution,
    plan,
    traceability,
    gateOutput: readOptionalJson(join(input.gateOutputDirectory, "gate.json")),
    jobs: input.jobs ?? jobsFromNeeds(input.needs, jobNames),
    observations,
    ...(jobDependencies ? {jobDependencies} : {}),
    documents: documentLinks(input.execution, path => {
      try {
        input.readRepositoryFile(path);
        return true;
      } catch {
        return false;
      }
    }),
  });
}

// 出力を書く。既存ファイルは上書きしない（"wx"）。JSON・Markdown・HTML・AI向けJSONは同じ report から作る。
// AI向けの ai-context.json は先に作っておき、作れなかった場合は書かない（Summaryにも載せない）。
// その失敗で Human Interface（summary.md / dashboard.html / quality-report.json）を失わないようにする。
// aiContext を引数で渡せるのは、生成失敗時の挙動をTestで確かめるため。null は「作れなかった」を表す
// （JavaScriptでは引数に undefined を渡すと既定値が使われるため、undefined では表せない）。
export function writeReport(
  report: QualityReport,
  outputDirectory: string,
  options: {dashboardArtifact?: string; history?: HistoryAnalysis; snapshotNote?: string} = {},
  aiContext: string | null = tryRenderAiContext(report) ?? null,
): void {
  if (!lstatSync(outputDirectory).isDirectory()) throw Error("output");
  // 生成できたことと保存できたことを分ける。ai-context.json は Summary より先に保存し、
  // 保存できた場合だけ Summary に載せる。保存に失敗しても Human Interface（JSON・Summary・Dashboard）は書く。
  let aiContextSaved = false;
  if (aiContext === null) {
    console.error("AI_CONTEXT_UNAVAILABLE");
  } else {
    try {
      writeFileSync(join(outputDirectory, reportFiles.ai), aiContext, {flag: "wx"});
      aiContextSaved = true;
    } catch {
      console.error("AI_CONTEXT_NOT_SAVED");
    }
  }
  writeFileSync(join(outputDirectory, reportFiles.json), JSON.stringify(report, null, 2) + "\n", {flag: "wx"});
  writeFileSync(join(outputDirectory, reportFiles.markdown), renderMarkdown(report, {...options, aiContextAvailable: aiContextSaved}), {flag: "wx"});
  writeFileSync(join(outputDirectory, reportFiles.html), renderHtml(report, options), {flag: "wx"});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = process.env;
    const output = env.REPORT_OUTPUT;
    const evidence = env.REPORT_EVIDENCE_DIR;
    const gateOutput = env.REPORT_GATE_OUTPUT;
    if (!output || !evidence || !gateOutput || process.argv.length !== 2) throw Error("arguments");
    const repository = env.GITHUB_REPOSITORY ?? "";
    const execution: ExecutionContext = {
      repository,
      commit: env.GITHUB_SHA ?? "",
      runId: env.GITHUB_RUN_ID ?? "",
      attempt: env.GITHUB_RUN_ATTEMPT ?? "",
    };
    if (env.GITHUB_EVENT_NAME && /^[a-z_]{1,40}$/.test(env.GITHUB_EVENT_NAME)) execution.event = env.GITHUB_EVENT_NAME;
    if (env.GITHUB_REF && /^refs\/[A-Za-z0-9._\/-]{1,200}$/.test(env.GITHUB_REF)) execution.ref = env.GITHUB_REF;
    if (env.GITHUB_SERVER_URL === "https://github.com") {
      execution.runUrl = "https://github.com/" + repository + "/actions/runs/" + execution.runId + "/attempts/" + execution.attempt;
    }
    const generatedAt = env.REPORT_GENERATED_AT && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(env.REPORT_GENERATED_AT)
      ? env.REPORT_GENERATED_AT
      : new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const report = generateReport({
      source: "ci",
      generatedAt,
      execution,
      readRepositoryFile: path => readFileSync(path),
      evidenceDirectory: evidence,
      gateOutputDirectory: gateOutput,
      needs: env.GATE_NEEDS,
    });
    const artifact = "quality-report-" + execution.runId + "-" + execution.attempt;
    writeReport(report, output, {dashboardArtifact: artifact});
  } catch {
    console.error("QUALITY_REPORT_FAILED");
    process.exitCode = 1;
  }
}
