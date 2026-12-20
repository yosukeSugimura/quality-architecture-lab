// Snapshot Builder（ローカル実行専用。CIでは使わない）:
// ダウンロード済みのArtifactとGitHub Jobs APIの記録から、過去Runの QualityReport を再構成する。
//
// 目的: Artifactは7日で失効するため、判断に必要な最小限の情報（固定コード・既知のID・件数・時間）だけを
// Sanitized Snapshot として残す。Raw Log・TAP・ZIPは残さない。
//
// 過去Runは「当時のPlan」で再構成する。Plan・設計資料・workflowは、そのRunの Identity Commit から
// git show で読む（現在の作業ツリーのManifestで過去Runを評価しない）。
//
// Identity Commit の確認: workflow_dispatch ではRunの head_sha と一致すること。pull_request では
// PRのmerge commit（GITHUB_SHA）であり、その親に head_sha が含まれることを git で確認する。
//
// 使い方:
//   build   <artifacts-dir> <run.json> <jobs.json> <identity-commit>  > run-<id>-<attempt>.json
//           generatedAt にはSnapshotを作成した実際の時刻を入れる（推測した時刻や手入力の値は使わない）。
//   history <report.json>...                                                      > history.json
//   render  <docs/evidence/phase5/index.json> <output-dir>     （公開用のHTML Dashboardを書く）
// build / history はダウンロード済みArtifactを使うため、Artifactの保持期間（7日）内にだけ実行できる。
// render は Repository に残した Sanitized Snapshot だけから実行でき、いつでも再現できる。
import {execFileSync} from "node:child_process";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {pathToFileURL} from "node:url";
import {currentPlanRules} from "../gate/plan.ts";
import type {PlanRules} from "../gate/plan.ts";
import type {JobRecord} from "./build.ts";
import {generateReport} from "./cli.ts";
import {analyzeHistory} from "./history.ts";
import type {HistoryAnalysis} from "./history.ts";
import {renderHtml} from "./html.ts";
import type {ExecutionContext, JobExecutionState, QualityReport} from "./model.ts";

// Phase 4（8 Scope / 3 Manifest）の時点のPlan条件。当時の ci.ts に固定されていた定数と同じ。
export const phase4PlanRules: PlanRules = {
  scopeCount: 8,
  manifestNames: ["required-cases.json", "required-safety-cases.json", "required-gate-cases.json"],
};

type ApiJob = {name: string; status: string; conclusion: string | null; html_url: string; started_at: string | null; completed_at: string | null};
type ApiRun = {id: number; run_attempt: number; head_sha: string; event: string; head_branch: string; run_started_at: string; html_url: string; repository: {full_name: string}};

const conclusionToState: Record<string, JobExecutionState> = {
  success: "Success", failure: "Failure", skipped: "Skipped", cancelled: "Cancelled",
};

export function jobsFromApi(jobs: ApiJob[]): Record<string, JobRecord> {
  const records: Record<string, JobRecord> = {};
  for (const job of jobs) {
    const state: JobExecutionState = job.status !== "completed"
      ? "Pending"
      : conclusionToState[job.conclusion ?? ""] ?? "Unknown";
    const record: JobRecord = {state, url: job.html_url};
    if (job.started_at && job.completed_at) {
      const duration = Date.parse(job.completed_at) - Date.parse(job.started_at);
      if (Number.isFinite(duration) && duration >= 0) record.durationMs = duration;
    }
    records[job.name] = record;
  }
  return records;
}

function git(args: string[]): Buffer {
  return execFileSync("git", args, {maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"]});
}

export function buildSnapshot(
  artifactsDirectory: string,
  run: ApiRun,
  jobs: ApiJob[],
  identityCommit: string,
  generatedAt: string,
): QualityReport {
  if (!/^[a-f0-9]{40}$/.test(identityCommit)) throw Error("commit");
  if (run.event === "pull_request") {
    const parents = git(["rev-list", "--parents", "-n", "1", identityCommit]).toString("utf8").trim().split(" ").slice(1);
    if (!parents.includes(run.head_sha)) throw Error("identity commit is not the merge commit of this run");
  } else if (identityCommit !== run.head_sha) {
    throw Error("identity commit differs from head");
  }

  const readAtCommit = (path: string) => git(["show", identityCommit + ":" + path]);
  // 当時のPlanにReporting用Manifestがあれば現行条件、なければPhase 4の条件で読む。
  let rules: PlanRules = currentPlanRules;
  try {
    readAtCommit("verification/required-report-cases.json");
  } catch {
    rules = phase4PlanRules;
  }

  const execution: ExecutionContext = {
    repository: run.repository.full_name,
    commit: identityCommit,
    runId: String(run.id),
    attempt: String(run.run_attempt),
    event: run.event,
    runStartedAt: run.run_started_at,
    runUrl: run.html_url + "/attempts/" + run.run_attempt,
  };
  return generateReport({
    source: "snapshot",
    generatedAt,
    execution,
    readRepositoryFile: readAtCommit,
    planRules: rules,
    evidenceDirectory: artifactsDirectory,
    gateOutputDirectory: artifactsDirectory + "/gate-decision-" + run.id + "-" + run.run_attempt,
    jobs: jobsFromApi(jobs.filter(job => job.name !== "quality-gate")),
  });
}

// 公開用Snapshotの索引（docs/evidence/phase5/index.json）。どのRunを、どの説明で公開するかのレビュー対象。
export type SnapshotIndex = {
  capturedAt: string;
  note: string;
  runs: {runId: string; attempt: string; scenario: string; kind: "execution"; file?: string; slug?: string}[];
  history: HistoryAnalysis;
};

export function renderSnapshots(indexPath: string, outputDirectory: string): string[] {
  const index: SnapshotIndex = JSON.parse(readFileSync(indexPath, "utf8"));
  mkdirSync(outputDirectory, {recursive: true});
  const written: string[] = [];
  for (const entry of index.runs) {
    if (!entry.file || !entry.slug || !/^[a-z0-9-]+$/.test(entry.slug)) continue;
    const report: QualityReport = JSON.parse(readFileSync(join(dirname(indexPath), entry.file), "utf8"));
    if (report.execution.runId !== entry.runId || report.execution.attempt !== entry.attempt) throw Error("index mismatch");
    const snapshotNote = "公開用のSanitized Snapshotです（実際のGitHub Actions Run " + entry.runId + " / Attempt " + entry.attempt
      + "、Commit " + report.execution.commit.slice(0, 7) + "、取得 " + index.capturedAt + "）。リアルタイムの品質状態ではありません。"
      + entry.scenario;
    const path = join(outputDirectory, entry.slug + ".html");
    writeFileSync(path, renderHtml(report, {history: index.history, snapshotNote}));
    written.push(path);
  }
  return written;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "build" && args.length === 4) {
    const [artifacts, runPath, jobsPath, commit] = args;
    const generatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const run: ApiRun = JSON.parse(readFileSync(runPath, "utf8"));
    const jobs: ApiJob[] = JSON.parse(readFileSync(jobsPath, "utf8")).jobs;
    process.stdout.write(JSON.stringify(buildSnapshot(artifacts, run, jobs, commit, generatedAt)) + "\n");
  } else if (mode === "history" && args.length > 0) {
    const reports: QualityReport[] = args.map(path => JSON.parse(readFileSync(path, "utf8")));
    process.stdout.write(JSON.stringify(analyzeHistory(reports), null, 1) + "\n");
  } else if (mode === "render" && args.length === 2) {
    for (const path of renderSnapshots(args[0], args[1])) console.log(path);
  } else {
    console.error("usage: snapshot.ts build|history|render ...");
    process.exitCode = 2;
  }
}
