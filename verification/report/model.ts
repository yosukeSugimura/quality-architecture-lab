// Structured Evidence Model（schemaVersion 1）。
// Reporting Engine が生成する quality-report.json の型であり、Step Summary と HTML Dashboard は
// この1つのモデルだけから描画する（表示ごとに集計し直さないため、件数が食い違わない）。
//
// 状態は互いに独立した次の6つで表す。1つの状態から別の状態を推測で埋めない。
// - GateDecision          : 既存Quality Gate（gate.json）が出した判定。Reportは再判定しない。
// - JobExecutionState     : GitHub Actions が記録したJobの実際の結果（needs / Jobs API）。
// - CaseObservation       : Test Runnerの出力から観測できた個々のCaseの結果。
// - EvidenceValidationState: Scope単位のEvidenceを、Gateが検証済みとしたかどうか。
// - GuaranteeState        : Guaranteeに対応する必須Caseが、検証済みEvidenceで確認できたかどうか。
// - MergeState            : GitHub側のMerge可否。Reportは取得しない（取得できない）ことを明示する。
//
// 担当しないこと: 合否判定（verification/gate/）、Merge Enforcement（Ruleset）。

export const reportSchema = "quality-architecture-lab/quality-report";
export const reportSchemaVersion = 1;

export type GateDecision = "PASS" | "FAIL" | "UNAVAILABLE";

export type JobExecutionState = "Success" | "Failure" | "Skipped" | "Cancelled" | "Pending" | "Unknown";

export type CaseObservation = "Passed" | "Failed" | "Skipped" | "Cancelled" | "Todo" | "Not Observed";

export type EvidenceValidationState = "Valid" | "Missing" | "Invalid" | "Unverified";

export type GuaranteeState = "Verified" | "Violation Observed" | "Unverified" | "Not Applicable";

// 観測の出どころ。
// - gate-validated: Gateが当該ScopeのEvidenceを検証済み（Case結果はpassで確定している）。
// - diagnostic    : Gateが検証しなかった（できなかった）Scopeの出力を、調査用に読んだだけの参考情報。
// - none          : 観測なし。
export type ObservationSource = "gate-validated" | "diagnostic" | "none";

// Test Layer。Test Layerの件数比率は品質スコアではない（表示上も比率を評価に使わない）。
export type TestLayer = "Static" | "Unit" | "Integration" | "Infrastructure Safety" | "E2E";

// Scopeが何を検証しているか。
export type VerificationDomain = "Product" | "Infrastructure Safety" | "Quality Gate" | "Reporting";

export type FailureClass =
  | "Job Execution"
  | "Evidence Transport"
  | "Execution Identity"
  | "Manifest Integrity"
  | "Runtime Verification"
  | "Report Format"
  | "Static Check"
  | "Verification Result"
  | "Decision Output"
  | "Unclassified";

export type ExecutionContext = {
  repository: string;
  commit: string;
  runId: string;
  attempt: string;
  event?: string;
  ref?: string;
  runStartedAt?: string;
  runUrl?: string;
};

// gate.json をそのまま写したもの。issues は Gate の固定コードと既知IDだけを含む。
export type GateReason = {code: string; job?: string; caseId?: string; guarantees?: string[]};

export type GateRecord = {
  decision: GateDecision;
  // UNAVAILABLE のときの理由（Reporting側の観測。Gateのコードではない）。
  unavailableReason?: "GATE_OUTPUT_MISSING" | "GATE_OUTPUT_INVALID" | "GATE_CONTEXT_MISMATCH";
  reasons: GateReason[];
  omitted: number;
  // Gateの診断から、どのScopeが検証を通過したかを特定できるか。
  // 診断が省略されている・Jobに紐付かない診断がある場合は特定できない。
  attributable: boolean;
};

export type ScopeReport = {
  job: string;
  layer: string;
  testLayer: TestLayer;
  domain: VerificationDomain;
  manifest: string;
  required: number;
  jobState: JobExecutionState;
  jobUrl?: string;
  jobDurationMs?: number;
  evidence: EvidenceValidationState;
  // Artifactディレクトリが観測できたか（Reporting側の観測）。
  artifactObserved: boolean;
  observationSource: ObservationSource;
  // 診断用の観測を捨てた理由（例: 識別情報が当該Run / Attemptと一致しない）。
  observationNote?: "IDENTITY_NOT_CURRENT" | "REPORT_UNREADABLE";
  observed: ObservationCounts;
  verified: number;
  unverified: number;
  // Test Runnerが出力した実行時間（TAPの duration_ms）。Jobの所要時間ではない。
  testDurationMs?: number;
  // このScopeについて Gate（collector.ts）が確認する項目。レビュー済みPlanから導出する。
  // Evidence が Valid のときに限り「すべて確認済み」を意味する。Valid 以外では確認済みと扱わない。
  // Phase 5.1 で追加した任意項目（それ以前のSnapshotには含まれない）。
  gateChecks?: string[];
  // このScopeを再実行する既存のコマンド（scopes.json の command）。Phase 5.2 で追加した任意項目。
  command?: string;
  // 専用の静かなDocker daemon（またはGitHub-hosted runner）でしか実行してはいけないScopeか（実DBを使う）。
  isolatedDockerRequired?: boolean;
  reasons: GateReason[];
  guarantees: string[];
};

export type ObservationCounts = Record<CaseObservation, number>;

export type CaseReport = {
  id: string;
  kind: "check" | "case";
  testName: string;
  job: string;
  layer: string;
  testLayer: TestLayer;
  guarantees: string[];
  observation: CaseObservation;
  source: ObservationSource;
  verified: boolean;
  durationMs?: number;
  // ManifestのsourceにあるTest File（またはStatic checkの対象ファイル）。レビュー済みのPlanから取り、
  // リポジトリ内の相対パスとして妥当な場合だけ入れる。Phase 5.2 で追加した任意項目。
  sourceFiles?: string[];
};

export type GuaranteeReport = {
  id: string;
  risks: string[];
  contracts: string[];
  primaryLayer: string;
  conditional: boolean;
  scopes: string[];
  testLayers: TestLayer[];
  required: number;
  verified: number;
  failedObserved: number;
  state: GuaranteeState;
};

// Guarantee ID を持たない必須検証（ADR 0003 の Infrastructure Safety）。Guarantee IDを作らずに別枠で表す。
export type NonGuaranteeScope = {
  job: string;
  basis: string;
  required: number;
  verified: number;
  state: GuaranteeState;
};

export type LayerReport = {
  testLayer: TestLayer;
  conditional: boolean;
  scopes: string[];
  required: number;
  verified: number;
  unverified: number;
};

export type FailureItem = {
  code: string;
  // gate: gate.json に記録された既存Gateのコード。report: Reporting側の観測（Gateの出力ではない）。
  origin: "gate" | "report";
  failureClass: FailureClass;
  meaning: string;
  investigation: string;
  jobs: string[];
  caseIds: string[];
  // 対象Scopeで、診断観測（未検証）により失敗・cancelを観測したCase。原因の断定ではない。
  observedFailedCases: string[];
  affectedGuarantees: string[];
  // 以下は Phase 5.2 で追加した任意項目（それ以前のSnapshotには含まれない）。
  // 対象Scopeで観測できなかったCase（Not Observed）。
  notObservedCases?: string[];
  // 確認できなくなるGuaranteeに対応するRisk / Contract（設計資料の対応表から引いたもの）。
  affectedRisks?: string[];
  affectedContracts?: string[];
};

export type CausalChain = {
  // 原因として観測された事実と、その結果として観測された事実。推測ではなく観測だけを並べる。
  steps: string[];
};

export type Totals = {
  requiredItems: number;
  staticChecks: number;
  testCases: number;
  observed: ObservationCounts;
  // observed を Test Case と Static check に分けたもの（Phase 5.2 で追加した任意項目）。
  // 「観測された結果」であり、保証確認済み（verifiedItems）とは別の数。
  testCaseObserved?: ObservationCounts;
  staticCheckObserved?: ObservationCounts;
  verifiedItems: number;
  unverifiedItems: number;
  evidenceScopes: Record<EvidenceValidationState, number>;
  scopeCount: number;
  jobs: Record<JobExecutionState, number>;
  guarantees: Record<GuaranteeState, number>;
};

export type TraceRisk = {id: string; description: string; priority: string};
export type TraceContract = {id: string; summary: string};

export type QualityReport = {
  schema: typeof reportSchema;
  schemaVersion: typeof reportSchemaVersion;
  source: "ci" | "snapshot";
  generatedAt: string;
  execution: ExecutionContext;
  runtime: {node?: string; postgresServerVersion?: string; postgresImage?: string};
  gate: GateRecord;
  merge: {observed: false; statement: string};
  totals: Totals;
  scopes: ScopeReport[];
  layers: LayerReport[];
  guarantees: GuaranteeReport[];
  nonGuaranteeScopes: NonGuaranteeScope[];
  cases: CaseReport[];
  failures: {primary?: FailureItem; items: FailureItem[]; chain?: CausalChain};
  traceability: {risks: TraceRisk[]; contracts: TraceContract[]; documents: Record<string, string>};
};
