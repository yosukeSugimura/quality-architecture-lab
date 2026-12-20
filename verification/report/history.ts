// Historical Quality Analysis: 複数Runの QualityReport から、推移と傾向を集計する純粋関数。
//
// 原則:
// - 各Runの結果は、そのRunの Commit・Plan（当時のManifest）・Runtimeに紐付けたまま扱う。
//   異なるCommitの結果を、現在の保証として扱わない。
// - Flaky（同じ条件で結果が変わるCase）の候補は、同じCommit・同じRuntimeで、結果が観測された
//   Runが2つ以上ある場合だけ判定する。異なるCommitで成功・失敗が分かれただけでは Flaky としない。
// - データが足りない分析は「分析不能」と明示し、数値を作らない。
import type {FailureClass, GateDecision, QualityReport} from "./model.ts";

export type HistoryEntry = {
  runId: string;
  attempt: string;
  commit: string;
  event?: string;
  runStartedAt?: string;
  decision: GateDecision;
  primaryCode?: string;
  failureClasses: FailureClass[];
  requiredItems: number;
  verifiedItems: number;
  evidenceValid: number;
  scopeCount: number;
  jobsSucceeded: number;
  // 実行された（Success / Failure の）Jobなのに、Artifactを観測できなかったScope。
  missingArtifacts: string[];
  // Scope別のTest Runner時間（TAPの duration_ms）。取得できたものだけ。
  testDurations: Record<string, number>;
  // Scope別のJob所要時間（Jobs API）。取得できたものだけ。
  jobDurations: Record<string, number>;
};

export type CaseVariation = {
  analyzable: boolean;
  reason: string;
  comparableGroups: number;
  candidates: {caseId: string; commit: string; outcomes: string[]}[];
};

export type HistoryAnalysis = {
  entries: HistoryEntry[];
  decisions: Record<GateDecision, number>;
  failureClassCounts: Partial<Record<FailureClass, number>>;
  runsWithMissingEvidence: number;
  requiredItemChanges: {runId: string; attempt: string; from: number; to: number}[];
  reruns: {runId: string; attempts: string[]}[];
  scopeTestDuration: Record<string, {runs: number; minMs: number; maxMs: number}>;
  caseVariation: CaseVariation;
};

export function historyEntry(report: QualityReport): HistoryEntry {
  const testDurations: Record<string, number> = {};
  const jobDurations: Record<string, number> = {};
  for (const scope of report.scopes) {
    if (scope.testDurationMs !== undefined) testDurations[scope.job] = scope.testDurationMs;
    if (scope.jobDurationMs !== undefined) jobDurations[scope.job] = scope.jobDurationMs;
  }
  const entry: HistoryEntry = {
    runId: report.execution.runId,
    attempt: report.execution.attempt,
    commit: report.execution.commit,
    decision: report.gate.decision,
    // Failure Class は Gate のコードから数える。Reportingの観測（Artifact不在など）は同じ原因の結果であることが多く、
    // 数えると1つの原因を2回数えてしまう。ただし判定そのものが得られなかった場合は Decision Output として数える。
    failureClasses: [...new Set(report.failures.items
      .filter(item => item.origin === "gate" || item.code === "REPORT_GATE_DECISION_UNAVAILABLE")
      .map(item => item.failureClass))],
    requiredItems: report.totals.requiredItems,
    verifiedItems: report.totals.verifiedItems,
    evidenceValid: report.totals.evidenceScopes.Valid,
    scopeCount: report.totals.scopeCount,
    jobsSucceeded: report.totals.jobs.Success,
    missingArtifacts: report.scopes
      .filter(scope => !scope.artifactObserved && (scope.jobState === "Success" || scope.jobState === "Failure"))
      .map(scope => scope.job),
    testDurations,
    jobDurations,
  };
  if (report.execution.event) entry.event = report.execution.event;
  if (report.execution.runStartedAt) entry.runStartedAt = report.execution.runStartedAt;
  if (report.failures.primary) entry.primaryCode = report.failures.primary.code;
  return entry;
}

// 同じCommit・同じRuntimeの間でだけ、Caseの結果の違いを比べる。
function analyzeCaseVariation(reports: QualityReport[]): CaseVariation {
  const groups = new Map<string, QualityReport[]>();
  for (const report of reports) {
    const key = [report.execution.commit, report.runtime.node ?? "?", report.runtime.postgresServerVersion ?? "?"].join("|");
    groups.set(key, [...(groups.get(key) ?? []), report]);
  }
  const candidates: CaseVariation["candidates"] = [];
  let comparableGroups = 0;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    // 比べられるのは、両方のRunで結果が観測されたCaseだけ。
    const outcomes = new Map<string, Set<string>>();
    for (const report of members) {
      for (const item of report.cases) {
        if (item.observation === "Not Observed") continue;
        outcomes.set(item.id, new Set([...(outcomes.get(item.id) ?? []), item.observation]));
      }
    }
    if (outcomes.size === 0) continue;
    comparableGroups += 1;
    for (const [caseId, seen] of outcomes) {
      if (seen.size > 1) candidates.push({caseId, commit: members[0].execution.commit, outcomes: [...seen].sort()});
    }
  }
  if (comparableGroups === 0) {
    return {
      analyzable: false,
      reason: "同じCommit・同じRuntimeで結果が観測されたRunが2つ以上ないため、Caseの結果変動（Flaky）は分析できません。異なるCommit間の成功・失敗の違いは、Flakyの根拠にしていません。",
      comparableGroups,
      candidates,
    };
  }
  return {
    analyzable: true,
    reason: "同じCommit・同じRuntimeで結果が観測されたRunの間で比較しました。",
    comparableGroups,
    candidates,
  };
}

export function analyzeHistory(reports: QualityReport[]): HistoryAnalysis {
  const ordered = [...reports].sort((left, right) =>
    (left.execution.runStartedAt ?? "").localeCompare(right.execution.runStartedAt ?? "")
    || Number(left.execution.runId) - Number(right.execution.runId)
    || Number(left.execution.attempt) - Number(right.execution.attempt));
  const entries = ordered.map(historyEntry);

  const decisions: Record<GateDecision, number> = {PASS: 0, FAIL: 0, UNAVAILABLE: 0};
  const failureClassCounts: Partial<Record<FailureClass, number>> = {};
  for (const entry of entries) {
    decisions[entry.decision] += 1;
    for (const failureClass of entry.failureClasses) {
      failureClassCounts[failureClass] = (failureClassCounts[failureClass] ?? 0) + 1;
    }
  }

  // 必須件数の増減（そのRunのPlanに基づく件数の変化。保証の追加・削除の手がかり）。
  const requiredItemChanges: HistoryAnalysis["requiredItemChanges"] = [];
  for (let index = 1; index < entries.length; index += 1) {
    const previous = entries[index - 1];
    const current = entries[index];
    if (previous.requiredItems !== current.requiredItems) {
      requiredItemChanges.push({runId: current.runId, attempt: current.attempt, from: previous.requiredItems, to: current.requiredItems});
    }
  }

  const attemptsByRun = new Map<string, string[]>();
  for (const entry of entries) attemptsByRun.set(entry.runId, [...(attemptsByRun.get(entry.runId) ?? []), entry.attempt]);
  const reruns = [...attemptsByRun].filter(([, attempts]) => attempts.length > 1 || attempts.some(value => value !== "1"))
    .map(([runId, attempts]) => ({runId, attempts}));

  const scopeTestDuration: HistoryAnalysis["scopeTestDuration"] = {};
  for (const entry of entries) {
    for (const [job, duration] of Object.entries(entry.testDurations)) {
      const current = scopeTestDuration[job];
      scopeTestDuration[job] = current
        ? {runs: current.runs + 1, minMs: Math.min(current.minMs, duration), maxMs: Math.max(current.maxMs, duration)}
        : {runs: 1, minMs: duration, maxMs: duration};
    }
  }

  return {
    entries,
    decisions,
    failureClassCounts,
    runsWithMissingEvidence: entries.filter(entry => entry.missingArtifacts.length > 0).length,
    requiredItemChanges,
    reruns,
    scopeTestDuration,
    caseVariation: analyzeCaseVariation(ordered),
  };
}
