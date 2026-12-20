// Reporting Engine の中心: 入力（Plan・Traceability・Gate判定・Job状態・観測）から
// Structured Evidence Model（QualityReport）を組み立てる純粋関数。
//
// 守ること（Reporting Contract G-04。詳細は docs/reporting-contract.md）:
// 1. 合否は Gate の gate.json を正本とする。Reportで再判定しない。gate.json がない・壊れている・
//    別Runのものなら「判定未生成（UNAVAILABLE）」とし、PASSとは表示しない。
// 2. Evidence Valid は「Gateが当該Scopeを検証して問題がなかった」と gate.json から特定できる場合だけ。
//    診断が省略されている・Jobに紐付かない診断がある場合は、どのScopeもValidにしない。
// 3. 診断用の観測（Gateが検証しなかったScopeのTAP）は、保証確認済みとして数えない。
// 4. 必須件数・Guarantee・Test Layer はレビュー済みPlanとTraceabilityから導出し、ハードコードしない。
//    1つのCaseが複数Guaranteeに対応しても、全体件数では1回だけ数える。親Suiteは数えない。
// 5. Test失敗をProduct Contract違反と断定しない（"Violation Observed" は「失敗を観測した」の意味）。
//
// I/Oなし・時刻や環境変数に依存しない（generatedAt は引数で受け取る）。U-03 で意味を固定する。
import type {AssignedScope} from "../gate/plan.ts";
import type {ScopeObservation} from "./evidence.ts";
import {failureClassPriority, guideFor, reportObservations} from "./failure-classes.ts";
import type {ReportObservationCode} from "./failure-classes.ts";
import {reportSchema, reportSchemaVersion} from "./model.ts";
import type {
  CaseObservation,
  CaseReport,
  CausalChain,
  EvidenceValidationState,
  ExecutionContext,
  FailureItem,
  GateReason,
  GateRecord,
  GuaranteeReport,
  GuaranteeState,
  JobExecutionState,
  LayerReport,
  NonGuaranteeScope,
  ObservationCounts,
  QualityReport,
  ScopeReport,
  TestLayer,
  VerificationDomain,
} from "./model.ts";
import type {Traceability} from "./traceability.ts";

export type JobRecord = {state: JobExecutionState; url?: string; durationMs?: number};

export type BuildInput = {
  source: "ci" | "snapshot";
  generatedAt: string;
  execution: ExecutionContext;
  plan: AssignedScope[];
  traceability: Traceability;
  // gate.json を JSON.parse した値。ファイルがなければ undefined、解析できなければ "unparseable"。
  gateOutput: unknown;
  jobs: Record<string, JobRecord>;
  observations: Record<string, ScopeObservation>;
  // workflow上の依存関係（job → needs）。因果の表示にだけ使う。取得できなければ undefined。
  jobDependencies?: Record<string, string[]>;
  documents: Record<string, string>;
};

// ---------------------------------------------------------------------------
// 分類表（レビュー対象の定数）
// ---------------------------------------------------------------------------

// Plan の layer → Test Layer。未知の layer は例外にする（新しいScopeの分類を推測しない）。
const testLayerByPlanLayer: Record<string, TestLayer> = {
  "static": "Static",
  "unit": "Unit",
  "gate-unit": "Unit",
  "report-unit": "Unit",
  "integration-http-port": "Integration",
  "integration-real-db": "Integration",
  "integration-real-db-failure": "Integration",
  "gate-integration": "Integration",
  "report-integration": "Integration",
  "infrastructure-safety": "Infrastructure Safety",
};

// Manifest → 何を検証しているか。
const domainByManifest: Record<string, VerificationDomain> = {
  "required-cases.json": "Product",
  "required-safety-cases.json": "Infrastructure Safety",
  "required-gate-cases.json": "Quality Gate",
  "required-report-cases.json": "Reporting",
};

const nonGuaranteeBasis: Record<VerificationDomain, string> = {
  "Product": "Product（Guarantee IDなし）",
  "Infrastructure Safety": "ADR 0003 検証実行の安全条件（Product Guaranteeとは別）",
  "Quality Gate": "Quality Gate（Guarantee IDなし）",
  "Reporting": "Reporting（Guarantee IDなし）",
};

const testLayerOrder: TestLayer[] = ["Static", "Unit", "Integration", "Infrastructure Safety", "E2E"];

const jobStates: JobExecutionState[] = ["Success", "Failure", "Skipped", "Cancelled", "Pending", "Unknown"];
const observations: CaseObservation[] = ["Passed", "Failed", "Skipped", "Cancelled", "Todo", "Not Observed"];
const evidenceStates: EvidenceValidationState[] = ["Valid", "Missing", "Invalid", "Unverified"];
const guaranteeStates: GuaranteeState[] = ["Verified", "Violation Observed", "Unverified", "Not Applicable"];

// Gateのコード → そのScopeのEvidence状態。
// JOB_NOT_SUCCESS / INVALID_PLAN は、GateがArtifactを見る前に止めたことを意味するため「未検証」。
// TRANSPORT_FAILED は集合全体の拒否なので、Artifactを観測できなかったScopeだけ「欠落」、他は「未検証」。
// それ以外はGateがEvidenceを読んで不正と判断したもの。
function evidenceStateForCodes(codes: string[], artifactObserved: boolean): EvidenceValidationState {
  if (codes.includes("JOB_NOT_SUCCESS") || codes.includes("INVALID_PLAN")) return "Unverified";
  if (codes.includes("TRANSPORT_FAILED")) return artifactObserved ? "Unverified" : "Missing";
  return "Invalid";
}

function zeroCounts<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map(key => [key, 0])) as Record<K, number>;
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];

// ---------------------------------------------------------------------------
// 1. Gate Decision（gate.json の読み取り）
// ---------------------------------------------------------------------------

const safeToken = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);

// gate.json を検証して GateRecord にする。Reportが合否を決めることはない。
// 形式が想定と違う・当該Runと紐付かない場合は UNAVAILABLE。
export function readGateRecord(raw: unknown, execution: ExecutionContext, planJobs: ReadonlySet<string>): GateRecord {
  const unavailable = (reason: GateRecord["unavailableReason"]): GateRecord =>
    ({decision: "UNAVAILABLE", unavailableReason: reason, reasons: [], omitted: 0, attributable: false});

  if (raw === undefined) return unavailable("GATE_OUTPUT_MISSING");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return unavailable("GATE_OUTPUT_INVALID");
  const record = raw as Record<string, unknown>;

  // 当該 Commit / Run / Attempt の判定であること。context がない判定は、どのRunのものか分からない。
  const context = record.context as Record<string, unknown> | undefined;
  if (!context || typeof context !== "object"
    || context.commit !== execution.commit
    || context.runId !== execution.runId
    || context.attempt !== execution.attempt
  ) return unavailable("GATE_CONTEXT_MISMATCH");

  if (typeof record.pass !== "boolean" || !Array.isArray(record.issues)
    || !Number.isInteger(record.omitted) || (record.omitted as number) < 0
  ) return unavailable("GATE_OUTPUT_INVALID");

  const reasons: GateReason[] = [];
  let attributable = record.omitted === 0;
  for (const issue of record.issues as unknown[]) {
    if (!issue || typeof issue !== "object") return unavailable("GATE_OUTPUT_INVALID");
    const {code, job, id, guarantees} = issue as Record<string, unknown>;
    if (!safeToken(code)) return unavailable("GATE_OUTPUT_INVALID");
    const reason: GateReason = {code};
    // 計画にないJob名は表示しない。また、どのScopeの問題か特定できないため attributable を落とす。
    if (safeToken(job) && planJobs.has(job)) reason.job = job;
    else attributable = false;
    if (safeToken(id)) reason.caseId = id;
    if (Array.isArray(guarantees) && guarantees.every(safeToken)) reason.guarantees = [...guarantees];
    reasons.push(reason);
  }

  // PASS は「診断なし・省略なし」と両立する場合だけ受け入れる。矛盾していれば判定として扱わない。
  if (record.pass === true && (reasons.length > 0 || record.omitted !== 0)) return unavailable("GATE_OUTPUT_INVALID");
  if (record.pass === false && reasons.length === 0 && record.omitted === 0) return unavailable("GATE_OUTPUT_INVALID");

  return {decision: record.pass ? "PASS" : "FAIL", reasons, omitted: record.omitted as number, attributable};
}

// ---------------------------------------------------------------------------
// 2. Scope と Case
// ---------------------------------------------------------------------------

// Gate（collector.ts の collect）が、このScopeについて確認する項目。Planの設定から決まる。
// collector.ts の手順（Job結果 → Artifact取得 → ファイル集合 → Manifest → 識別情報 → 終了コード →
// Lockfile → Runtime → TAP）と同じ順に並べる。collector.ts を変えたら、ここも見直す。
export function gateChecksFor(plan: AssignedScope["plan"]): string[] {
  const checks = ["Job結果", "Artifact取得", "ファイル集合", "Manifest（bytes）", "識別情報（run.json）"];
  if (plan.report === "static") {
    checks.push("typecheck（exit / log）");
    return checks;
  }
  checks.push("Test Runner終了コード");
  if (plan.lockfile) checks.push("Lockfile（bytes）");
  if (plan.cleanup) checks.push("PostgreSQL Image digest", "server_version_num", "Cleanup記録");
  if (plan.physicalReplacement) checks.push("物理接続置換の記録");
  checks.push("TAP（必須Case・集計）");
  return checks;
}

function scopeEvidenceState(gate: GateRecord, job: string, artifactObserved: boolean): EvidenceValidationState {
  if (gate.decision === "PASS") return "Valid";
  if (gate.decision === "UNAVAILABLE" || !gate.attributable) return artifactObserved ? "Unverified" : "Missing";
  const codes = gate.reasons.filter(reason => reason.job === job).map(reason => reason.code);
  // FAIL判定で、このScopeに診断が1件もない = collector がこのScopeを検証して問題なしとした。
  if (codes.length === 0) return "Valid";
  return evidenceStateForCodes(codes, artifactObserved);
}

// Manifest の source（Test File / Static checkの対象）を、リポジトリ内の安全な相対パスの場合だけ取り出す。
// Manifestはレビュー済みだが、表示とAI向け出力に使うため、形式を確かめてから使う。
// 許可するのは src/ tests/ verification/ docs/ の下のファイルと、ルートの設定ファイル（例: tsconfig.json）だけ。
const safeRepositoryPath = (value: unknown): value is string =>
  typeof value === "string" && !value.includes("..")
  && (/^(src|tests|verification|docs)\/[A-Za-z0-9_./-]{1,200}$/.test(value) || /^[A-Za-z0-9_-]{1,64}\.json$/.test(value));

function sourceFilesOf(assigned: AssignedScope, caseId: string): string[] | undefined {
  const entry = assigned.manifest.entries.find(item => item.id === caseId) as {source?: unknown} | undefined;
  const raw = entry?.source;
  const values = Array.isArray(raw) ? raw : [raw];
  const files = values.filter(safeRepositoryPath);
  return files.length > 0 && files.length === values.length ? files : undefined;
}

function buildScopeAndCases(input: BuildInput, gate: GateRecord): {scopes: ScopeReport[]; cases: CaseReport[]} {
  const scopes: ScopeReport[] = [];
  const cases: CaseReport[] = [];

  for (const assigned of input.plan) {
    const {plan, cases: planned} = assigned;
    const testLayer = testLayerByPlanLayer[plan.layer];
    const domain = domainByManifest[plan.manifestName];
    if (!testLayer || !domain) throw Error("unclassified scope: " + plan.job);

    const observation = input.observations[plan.job]
      ?? {artifactObserved: false, identityCurrent: false, readable: false, cases: new Map()};
    const job = input.jobs[plan.job] ?? {state: "Unknown" as const};
    const evidence = scopeEvidenceState(gate, plan.job, observation.artifactObserved);
    const valid = evidence === "Valid";
    const source = valid ? "gate-validated" : observation.readable ? "diagnostic" : "none";

    const counts = zeroCounts(observations);
    let verified = 0;
    for (const item of planned) {
      const seen = observation.cases.get(item.testName);
      // Gateが検証したScopeでは、全必須Caseが pass で確定している（collector + decide の結果）。
      // それ以外は診断用の観測をそのまま使い、観測できなければ "Not Observed"。
      const caseObservation: CaseObservation = valid ? "Passed" : seen?.observation ?? "Not Observed";
      counts[caseObservation] += 1;
      if (valid) verified += 1;
      const sourceFiles = sourceFilesOf(assigned, item.id);
      cases.push({
        id: item.id,
        kind: plan.report === "static" ? "check" : "case",
        testName: item.testName,
        job: plan.job,
        layer: plan.layer,
        testLayer,
        guarantees: [...item.guarantees],
        observation: caseObservation,
        source: valid ? "gate-validated" : seen ? "diagnostic" : "none",
        verified: valid,
        ...(seen?.durationMs !== undefined ? {durationMs: seen.durationMs} : {}),
        ...(sourceFiles ? {sourceFiles} : {}),
      });
    }

    const scope: ScopeReport = {
      job: plan.job,
      layer: plan.layer,
      testLayer,
      domain,
      manifest: plan.manifestName,
      required: planned.length,
      jobState: job.state,
      evidence,
      artifactObserved: observation.artifactObserved,
      observationSource: source,
      observed: counts,
      verified,
      unverified: planned.length - verified,
      reasons: gate.reasons.filter(reason => reason.job === plan.job),
      guarantees: unique(planned.flatMap(item => item.guarantees)).sort(),
      gateChecks: gateChecksFor(plan),
      command: plan.command,
      isolatedDockerRequired: plan.cleanup !== undefined,
    };
    if (job.url) scope.jobUrl = job.url;
    if (job.durationMs !== undefined) scope.jobDurationMs = job.durationMs;
    if (observation.testDurationMs !== undefined) scope.testDurationMs = observation.testDurationMs;
    if (observation.artifactObserved && !observation.identityCurrent) scope.observationNote = "IDENTITY_NOT_CURRENT";
    else if (observation.identityCurrent && !observation.readable) scope.observationNote = "REPORT_UNREADABLE";
    scopes.push(scope);
  }
  return {scopes, cases};
}

// ---------------------------------------------------------------------------
// 3. Guarantee / Test Layer
// ---------------------------------------------------------------------------

function guaranteeState(required: number, verified: number, failedObserved: number, conditional: boolean): GuaranteeState {
  // 条件付き保証（例: E-01。UIがないため対象外）は、必須Caseがない限り「対象外」。未検証や欠落とは区別する。
  if (required === 0) return conditional ? "Not Applicable" : "Unverified";
  if (verified === required) return "Verified";
  if (failedObserved > 0) return "Violation Observed";
  return "Unverified";
}

function buildGuarantees(input: BuildInput, cases: CaseReport[]): GuaranteeReport[] {
  const known = new Set(input.traceability.guarantees.map(item => item.id));
  // Manifestが参照するGuaranteeは、すべて設計資料に定義されていなければならない。
  for (const item of cases) {
    for (const id of item.guarantees) if (!known.has(id)) throw Error("guarantee not in mapping: " + id);
  }
  return input.traceability.guarantees.map(trace => {
    const related = cases.filter(item => item.guarantees.includes(trace.id));
    const verified = related.filter(item => item.verified).length;
    const failedObserved = related.filter(item => item.observation === "Failed").length;
    return {
      id: trace.id,
      risks: trace.risks,
      contracts: trace.contracts,
      primaryLayer: trace.primaryLayer,
      conditional: trace.conditional,
      scopes: unique(related.map(item => item.job)),
      testLayers: unique(related.map(item => item.testLayer)),
      required: related.length,
      verified,
      failedObserved,
      state: guaranteeState(related.length, verified, failedObserved, trace.conditional),
    };
  });
}

function buildNonGuaranteeScopes(scopes: ScopeReport[], cases: CaseReport[]): NonGuaranteeScope[] {
  return scopes.flatMap(scope => {
    const related = cases.filter(item => item.job === scope.job && item.guarantees.length === 0);
    if (related.length === 0) return [];
    const verified = related.filter(item => item.verified).length;
    const failedObserved = related.filter(item => item.observation === "Failed").length;
    return [{
      job: scope.job,
      basis: nonGuaranteeBasis[scope.domain],
      required: related.length,
      verified,
      state: guaranteeState(related.length, verified, failedObserved, false),
    }];
  });
}

function buildLayers(scopes: ScopeReport[], guarantees: GuaranteeReport[]): LayerReport[] {
  return testLayerOrder.flatMap(testLayer => {
    const members = scopes.filter(scope => scope.testLayer === testLayer);
    // E2E は必須Scopeがない。条件付きGuaranteeの主な層がE2Eであれば「Conditional」として行を出す。
    const conditional = members.length === 0
      && guarantees.some(item => item.conditional && /E2E/.test(item.primaryLayer));
    if (members.length === 0 && !conditional) return [];
    const required = members.reduce((total, scope) => total + scope.required, 0);
    const verified = members.reduce((total, scope) => total + scope.verified, 0);
    return [{testLayer, conditional, scopes: members.map(scope => scope.job), required, verified, unverified: required - verified}];
  });
}

// ---------------------------------------------------------------------------
// 4. Failure Explorer（最初に確認すべき問題・影響範囲・観測された因果）
// ---------------------------------------------------------------------------

const jobStateRank: Record<JobExecutionState, number> = {
  Failure: 0, Cancelled: 1, Unknown: 2, Pending: 3, Skipped: 4, Success: 5,
};

function buildFailures(
  input: BuildInput,
  gate: GateRecord,
  scopes: ScopeReport[],
  guarantees: GuaranteeReport[],
  cases: CaseReport[],
): QualityReport["failures"] {
  const jobOrder = (jobs: string[]) => [...jobs].sort((left, right) => {
    const rank = jobStateRank[input.jobs[left]?.state ?? "Unknown"] - jobStateRank[input.jobs[right]?.state ?? "Unknown"];
    return rank !== 0 ? rank : scopes.findIndex(scope => scope.job === left) - scopes.findIndex(scope => scope.job === right);
  });
  // あるJob群のEvidenceが確認できないとき、確認できなくなるGuarantee（実際の障害かどうかは別の判断）。
  const affectedBy = (jobs: string[], explicit: string[]) => {
    const fromScopes = cases.filter(item => jobs.includes(item.job) && !item.verified).flatMap(item => item.guarantees);
    const ids = new Set([...fromScopes, ...explicit]);
    return guarantees.filter(item => ids.has(item.id) && item.state !== "Verified").map(item => item.id);
  };

  const observedFailures = (jobs: string[]) => cases
    .filter(item => jobs.includes(item.job) && (item.observation === "Failed" || item.observation === "Cancelled"))
    .map(item => item.id);

  const notObserved = (jobs: string[]) => cases
    .filter(item => jobs.includes(item.job) && item.observation === "Not Observed")
    .map(item => item.id);
  // 確認できなくなるGuaranteeに対応する Risk / Contract（設計資料の対応表をそのまま引く）。
  const tracedTo = (guaranteeIds: string[]) => {
    const related = guarantees.filter(item => guaranteeIds.includes(item.id));
    return {
      affectedRisks: unique(related.flatMap(item => item.risks)).sort(),
      affectedContracts: unique(related.flatMap(item => item.contracts)).sort(),
    };
  };

  const items: FailureItem[] = [];
  const codes = unique(gate.reasons.map(reason => reason.code));
  for (const code of codes) {
    const matching = gate.reasons.filter(reason => reason.code === code);
    const jobs = jobOrder(unique(matching.flatMap(reason => reason.job ? [reason.job] : [])));
    const guide = guideFor(code);
    items.push({
      code,
      origin: "gate",
      failureClass: guide.failureClass,
      meaning: guide.meaning,
      investigation: guide.investigation,
      jobs,
      caseIds: unique(matching.flatMap(reason => reason.caseId ? [reason.caseId] : [])),
      observedFailedCases: observedFailures(jobs),
      affectedGuarantees: affectedBy(jobs, matching.flatMap(reason => reason.guarantees ?? [])),
      notObservedCases: notObserved(jobs),
      ...tracedTo(affectedBy(jobs, matching.flatMap(reason => reason.guarantees ?? []))),
    });
  }

  const addObservation = (code: ReportObservationCode, jobs: string[]) => {
    const guide = reportObservations[code];
    items.push({
      code,
      origin: "report",
      failureClass: guide.failureClass,
      meaning: guide.meaning,
      investigation: guide.investigation,
      jobs,
      caseIds: [],
      observedFailedCases: [],
      affectedGuarantees: affectedBy(jobs, []),
      notObservedCases: notObserved(jobs),
      ...tracedTo(affectedBy(jobs, [])),
    });
  };
  if (gate.decision === "UNAVAILABLE") addObservation("REPORT_GATE_DECISION_UNAVAILABLE", scopes.map(scope => scope.job));
  // Artifactが期待されるのは、実行されたJob（Success / Failure）だけ。skip / cancel されたJobに
  // Artifactがないのは結果であって別の問題ではないため、ここには出さない（因果は chain で示す）。
  const absent = scopes
    .filter(scope => !scope.artifactObserved && (scope.jobState === "Success" || scope.jobState === "Failure"))
    .map(scope => scope.job);
  if (gate.decision !== "PASS" && absent.length > 0) addObservation("REPORT_ARTIFACT_ABSENT", absent);

  // 上流の問題（判定・計画・実行・取得）を先に。同じ分類では Gate のコードを Reporting の観測より先に。
  items.sort((left, right) => {
    const byClass = failureClassPriority.indexOf(left.failureClass) - failureClassPriority.indexOf(right.failureClass);
    if (byClass !== 0) return byClass;
    return (left.origin === "gate" ? 0 : 1) - (right.origin === "gate" ? 0 : 1);
  });

  const failures: QualityReport["failures"] = {items};
  if (items[0]) failures.primary = items[0];
  const chain = observedChain(input, gate, scopes);
  if (chain) failures.chain = chain;
  return failures;
}

// Evidenceから因果がはっきり言える場合だけ、観測を順に並べる。言えない場合は何も返さない。
function observedChain(input: BuildInput, gate: GateRecord, scopes: ScopeReport[]): CausalChain | undefined {
  if (gate.decision !== "FAIL") return undefined;
  const stateOf = (job: string) => input.jobs[job]?.state ?? "Unknown";
  const failed = scopes.filter(scope => stateOf(scope.job) === "Failure").map(scope => scope.job);
  const skipped = scopes.filter(scope => stateOf(scope.job) === "Skipped").map(scope => scope.job);
  const valid = scopes.filter(scope => scope.evidence === "Valid").length;

  // (a) 上流Jobの失敗 → 依存Jobのskip。skipされた全Jobが、失敗したJobに依存していることをworkflowで確認できる場合だけ。
  const dependencies = input.jobDependencies;
  if (failed.length > 0 && skipped.length > 0 && dependencies
    && skipped.every(job => (dependencies[job] ?? []).some(need => failed.includes(need)))
  ) {
    return {steps: [
      failed.join(", ") + " が Failure",
      skipped.length + " Job が Skipped（workflow上 " + failed.join(", ") + " に依存し、実行されていない）",
      "必須Evidenceが揃わない（Evidence Valid " + valid + " / " + scopes.length + " Scope）",
      "Quality Gate: FAIL",
    ]};
  }

  // (b) 全Job成功 → 一部ScopeのArtifactを観測できない → Gateが集合全体を拒否（TRANSPORT_FAILED）。
  const allSucceeded = scopes.every(scope => stateOf(scope.job) === "Success");
  const absent = scopes.filter(scope => !scope.artifactObserved).map(scope => scope.job);
  const transportOnly = gate.reasons.length > 0 && gate.reasons.every(reason => reason.code === "TRANSPORT_FAILED");
  if (allSucceeded && absent.length > 0 && transportOnly) {
    return {steps: [
      "全 " + scopes.length + " Job が Success",
      absent.join(", ") + " のArtifactを当該Attemptで観測できない",
      "Gateが必須Evidence集合を不完全として全Scopeを拒否（TRANSPORT_FAILED）",
      "Quality Gate: FAIL",
    ]};
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// 5. 組み立て
// ---------------------------------------------------------------------------

export function buildReport(input: BuildInput): QualityReport {
  const planJobs = new Set(input.plan.map(scope => scope.plan.job));
  const gate = readGateRecord(input.gateOutput, input.execution, planJobs);
  const {scopes, cases} = buildScopeAndCases(input, gate);
  const guarantees = buildGuarantees(input, cases);
  const nonGuaranteeScopes = buildNonGuaranteeScopes(scopes, cases);
  const layers = buildLayers(scopes, guarantees);

  // 全体集計。Caseは1件につき1回だけ数える（Guaranteeが複数でも重複しない）。
  const observed = zeroCounts(observations);
  const testCaseObserved = zeroCounts(observations);
  const staticCheckObserved = zeroCounts(observations);
  for (const item of cases) {
    observed[item.observation] += 1;
    (item.kind === "case" ? testCaseObserved : staticCheckObserved)[item.observation] += 1;
  }
  const evidenceScopes = zeroCounts(evidenceStates);
  for (const scope of scopes) evidenceScopes[scope.evidence] += 1;
  const jobs = zeroCounts(jobStates);
  for (const scope of scopes) jobs[scope.jobState] += 1;
  const guaranteeCounts = zeroCounts(guaranteeStates);
  for (const item of guarantees) guaranteeCounts[item.state] += 1;
  const verifiedItems = cases.filter(item => item.verified).length;

  // Runtime は、Gateが検証済みのScopeから取れたものを優先して表示する。
  const runtime: QualityReport["runtime"] = {};
  for (const scope of scopes) {
    const observation = input.observations[scope.job];
    if (!observation || scope.evidence !== "Valid") continue;
    runtime.node ??= observation.node;
    runtime.postgresServerVersion ??= observation.postgresServerVersion;
    runtime.postgresImage ??= observation.postgresImage;
  }
  for (const key of Object.keys(runtime) as (keyof typeof runtime)[]) if (runtime[key] === undefined) delete runtime[key];

  const statement = gate.decision === "PASS"
    ? "Quality Gate条件を満たしました。Merge可否は、最新Revision・Branch状態を含めてGitHubのRulesetが判定します（このReportはMerge状態を取得していません）。"
    : "Quality Gate条件を満たしていません。必須Check quality-gate が成功しないため、RulesetのMerge条件を満たしません（実際のPR状態はGitHubで確認してください）。";

  return {
    schema: reportSchema,
    schemaVersion: reportSchemaVersion,
    source: input.source,
    generatedAt: input.generatedAt,
    execution: input.execution,
    runtime,
    gate,
    merge: {observed: false, statement},
    totals: {
      requiredItems: cases.length,
      staticChecks: cases.filter(item => item.kind === "check").length,
      testCases: cases.filter(item => item.kind === "case").length,
      observed,
      testCaseObserved,
      staticCheckObserved,
      verifiedItems,
      unverifiedItems: cases.length - verifiedItems,
      evidenceScopes,
      scopeCount: scopes.length,
      jobs,
      guarantees: guaranteeCounts,
    },
    scopes,
    layers,
    guarantees,
    nonGuaranteeScopes,
    cases,
    failures: buildFailures(input, gate, scopes, guarantees, cases),
    traceability: {
      risks: input.traceability.risks,
      contracts: input.traceability.contracts,
      documents: input.documents,
    },
  };
}

