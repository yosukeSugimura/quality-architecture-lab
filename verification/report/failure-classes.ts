// Failure Explorer の対応表: 既存Quality GateのReason Code → Failure Class・意味・調査開始地点。
//
// 正本は Gate のコード（decision.ts の ReasonCode と collector.ts の fail("...")）。
// ここにないコードを作って Gate の出力であるかのように表示しない。
// Reporting側で観測した事実（gate.json がない等）は origin: "report" として別に扱う（reportObservations）。
//
// 「調査開始地点」は、どこから見始めるかの案内であり、原因の断定や修正方法ではない。
import type {ReasonCode} from "../gate/decision.ts";
import type {FailureClass} from "./model.ts";

export type FailureGuide = {failureClass: FailureClass; meaning: string; investigation: string};

// collector.ts が返すコード。decision.ts の ReasonCode と合わせて、Gate が出しうるコードの全集合になる。
// collector.ts 側にコードが追加された場合は、U-03 のTestがこの一覧との差分を検出する。
export const collectorCodes = [
  "INVALID_PLAN",
  "JOB_NOT_SUCCESS",
  "TRANSPORT_FAILED",
  "FILE_SET",
  "MANIFEST_MISMATCH",
  "IDENTITY_MISMATCH",
  "RUNNER_EXIT",
  "STATIC_FAILED",
  "LOCKFILE_MISMATCH",
  "RUNTIME_MISMATCH",
  "INVALID_REPORT",
  "INVALID_EVIDENCE",
] as const;

export type CollectorCode = typeof collectorCodes[number];
export type GateCode = ReasonCode | CollectorCode;

// Record<GateCode, ...> にすることで、コードの追加漏れを typecheck（Static）で検出する。
export const gateFailureGuide: Record<GateCode, FailureGuide> = {
  JOB_NOT_SUCCESS: {
    failureClass: "Job Execution",
    meaning: "必須Jobが success で終わっていない（failure / skipped / cancelled / 結果なし）",
    investigation: "該当Jobのログ。skipped / cancelled の場合は、先に依存先Jobとworkflowのcancelを確認する",
  },
  TRANSPORT_FAILED: {
    failureClass: "Evidence Transport",
    meaning: "当該Run / Attemptの必須Evidence集合を取得できていない（Artifactの欠落・余分・取得失敗）",
    investigation: "各Jobの Retain scoped evidence step と、quality-gate Jobの Download step。Artifact一覧",
  },
  FILE_SET: {
    failureClass: "Evidence Transport",
    meaning: "Artifact内のファイル集合が、Scopeの期待するファイル集合と一致しない",
    investigation: "該当JobのEvidence出力（tee・exitファイル）と Artifact の中身",
  },
  IDENTITY_MISMATCH: {
    failureClass: "Execution Identity",
    meaning: "run.json の Commit / Run / Attempt / Job / Node が当該実行と一致しない",
    investigation: "Commit / Run / Attempt。部分的な再実行や、別RunのEvidenceが混ざっていないか",
  },
  MANIFEST_MISMATCH: {
    failureClass: "Manifest Integrity",
    meaning: "実行時に使われたManifestが、レビュー済みCheckoutのManifestとbytes単位で一致しない",
    investigation: "CheckoutのcommitとManifest（verification/*.json）の差分",
  },
  LOCKFILE_MISMATCH: {
    failureClass: "Manifest Integrity",
    meaning: "Safety Scopeで使われたLockfileが、レビュー済みCheckoutと一致しない",
    investigation: "package-lock.json の差分と npm ci の step",
  },
  INVALID_PLAN: {
    failureClass: "Manifest Integrity",
    meaning: "レビュー済みのScope計画またはManifestの形式が不正",
    investigation: "verification/gate/scopes.json と Manifest の変更差分",
  },
  INVALID_EXPECTED_SET: {
    failureClass: "Manifest Integrity",
    meaning: "期待集合（必須Case ID）が空または不正",
    investigation: "Manifestの必須Case定義",
  },
  DUPLICATE_EXPECTED_ID: {
    failureClass: "Manifest Integrity",
    meaning: "期待集合に同じCase IDが重複している",
    investigation: "Manifestの必須Case定義",
  },
  RUNTIME_MISMATCH: {
    failureClass: "Runtime Verification",
    meaning: "実DB Scopeで、digest固定のPostgreSQL Imageが使われたことを確認できない",
    investigation: "該当Jobの Verify pinned local Docker image step と Runtime Evidence",
  },
  STATIC_FAILED: {
    failureClass: "Static Check",
    meaning: "Static検証（typecheck）の成功を確認できない",
    investigation: "static Jobの typecheck ログ",
  },
  RUNNER_EXIT: {
    failureClass: "Verification Result",
    meaning: "Test Runnerの終了コードが0ではない",
    investigation: "該当JobのTest実行ログ",
  },
  INVALID_REPORT: {
    failureClass: "Report Format",
    meaning: "TAP Reportの形式が想定と違う（集計不一致・skip/todo・Runtime / Cleanupの記録欠落を含む）",
    investigation: "該当JobのTest実行ログ。Cleanup / Runtimeの診断行が出力されているか",
  },
  INVALID_EVIDENCE: {
    failureClass: "Report Format",
    meaning: "Evidenceを読み取れない（読み取り・解析中の例外）",
    investigation: "該当JobのArtifactの中身",
  },
  INVALID_RESULTS: {
    failureClass: "Report Format",
    meaning: "観測結果の形式が不正",
    investigation: "Collectorへの入力（該当JobのTAP）",
  },
  INVALID_RESULT: {
    failureClass: "Report Format",
    meaning: "観測結果の1件が不正な形式",
    investigation: "Collectorへの入力（該当JobのTAP）",
  },
  INVALID_STATUS: {
    failureClass: "Report Format",
    meaning: "観測結果に不正な状態が含まれる",
    investigation: "Collectorへの入力（該当JobのTAP）",
  },
  DUPLICATE_RESULT: {
    failureClass: "Report Format",
    meaning: "同じ必須Caseの結果が重複している",
    investigation: "該当JobのTAPと、Test名の重複",
  },
  UNEXPECTED_RESULT: {
    failureClass: "Report Format",
    meaning: "必須集合にない結果が含まれる（IDは表示しない）",
    investigation: "Test名とManifestの対応",
  },
  MISSING_RESULT: {
    failureClass: "Verification Result",
    meaning: "必須Caseの結果が観測されていない",
    investigation: "Test名とManifestの対応、該当JobのTest実行ログ",
  },
  FAILED_RESULT: {
    failureClass: "Verification Result",
    meaning: "必須Caseが失敗として記録された",
    investigation: "該当Caseのテストコードと実行ログ",
  },
  SKIPPED_RESULT: {
    failureClass: "Verification Result",
    meaning: "必須Caseがskipとして記録された",
    investigation: "該当Caseのskip条件",
  },
  CANCELLED_RESULT: {
    failureClass: "Verification Result",
    meaning: "必須Caseがcancelとして記録された",
    investigation: "該当Jobのtimeout・cancel",
  },
};

// Reporting側の観測。Gateのコードではないことが分かるように "REPORT_" を付ける。
export const reportObservations = {
  REPORT_GATE_DECISION_UNAVAILABLE: {
    failureClass: "Decision Output",
    meaning: "Gateの判定（gate.json）を取得できない、または当該Runのものではない。判定は未生成として扱う",
    investigation: "quality-gate Jobの Evaluate required evidence step のログ",
  },
  REPORT_ARTIFACT_ABSENT: {
    failureClass: "Evidence Transport",
    meaning: "Reportingが当該Run / AttemptのArtifactディレクトリを観測できなかったScope",
    investigation: "該当Jobの Retain scoped evidence step",
  },
} as const satisfies Record<string, FailureGuide>;

export type ReportObservationCode = keyof typeof reportObservations;

// 未知のコード（Gate側に追加されたが、この表が未更新のもの）は分類せずにそのまま扱う。
const unclassified: FailureGuide = {
  failureClass: "Unclassified",
  meaning: "この表に分類がないGateのコード",
  investigation: "quality-gate Jobのログと gate.json",
};

export function guideFor(code: string): FailureGuide {
  if (Object.hasOwn(gateFailureGuide, code)) return gateFailureGuide[code as GateCode];
  return unclassified;
}

// 最初に確認すべき問題の優先順。上流（実行・取得・識別）の問題があると、下流の結果は信頼できないため先に出す。
export const failureClassPriority: readonly FailureClass[] = [
  "Decision Output",
  "Manifest Integrity",
  "Job Execution",
  "Evidence Transport",
  "Execution Identity",
  "Runtime Verification",
  "Static Check",
  "Report Format",
  "Verification Result",
  "Unclassified",
];
