// 表示ラベル: Step Summary と HTML Dashboard で同じ言葉・同じ記号を使うための共通定義。
// 状態は色だけで区別しない。記号とテキストを必ず併記する。
import type {
  CaseObservation,
  EvidenceValidationState,
  GateDecision,
  GuaranteeState,
  JobExecutionState,
  ObservationSource,
} from "./model.ts";

export type Tone = "ok" | "bad" | "warn" | "muted";

export type Label = {icon: string; text: string; tone: Tone};

export const gateLabels: Record<GateDecision, Label & {headline: string}> = {
  PASS: {icon: "✅", text: "PASS", tone: "ok", headline: "必要な保証をすべて確認しました。"},
  FAIL: {icon: "❌", text: "FAIL", tone: "bad", headline: "必要な保証を確認できませんでした。"},
  UNAVAILABLE: {
    icon: "⚠️",
    text: "判定未生成",
    tone: "warn",
    headline: "Quality Gateの判定を取得できません。PASSとして扱わないでください。",
  },
};

export const jobLabels: Record<JobExecutionState, Label> = {
  Success: {icon: "✅", text: "Success", tone: "ok"},
  Failure: {icon: "❌", text: "Failure", tone: "bad"},
  Skipped: {icon: "⏭️", text: "Skipped", tone: "warn"},
  Cancelled: {icon: "🚫", text: "Cancelled", tone: "warn"},
  Pending: {icon: "⏳", text: "Pending", tone: "muted"},
  Unknown: {icon: "❔", text: "Unknown", tone: "muted"},
};

export const evidenceLabels: Record<EvidenceValidationState, Label> = {
  Valid: {icon: "✅", text: "Valid", tone: "ok"},
  Missing: {icon: "📭", text: "Missing", tone: "bad"},
  Invalid: {icon: "❌", text: "Invalid", tone: "bad"},
  Unverified: {icon: "❔", text: "Unverified", tone: "warn"},
};

export const observationLabels: Record<CaseObservation, Label> = {
  "Passed": {icon: "✅", text: "Passed", tone: "ok"},
  "Failed": {icon: "❌", text: "Failed", tone: "bad"},
  "Skipped": {icon: "⏭️", text: "Skipped", tone: "warn"},
  "Cancelled": {icon: "🚫", text: "Cancelled", tone: "warn"},
  "Todo": {icon: "📝", text: "Todo", tone: "warn"},
  "Not Observed": {icon: "❔", text: "Not Observed", tone: "muted"},
};

export const guaranteeLabels: Record<GuaranteeState, Label> = {
  "Verified": {icon: "✅", text: "Verified", tone: "ok"},
  "Violation Observed": {icon: "❌", text: "Violation Observed", tone: "bad"},
  "Unverified": {icon: "❔", text: "Unverified", tone: "warn"},
  "Not Applicable": {icon: "➖", text: "Not Applicable", tone: "muted"},
};

export const sourceLabels: Record<ObservationSource, string> = {
  "gate-validated": "Gate検証済み",
  "diagnostic": "診断観測（未検証）",
  "none": "観測なし",
};

// 各状態の意味。凡例として表示する。
export const stateDefinitions = {
  gate: "既存Quality Gate（gate.json）の判定。Reportは合否を再判定しない。",
  job: "GitHub Actions が記録した Job の実際の結果。",
  evidence: "Gate が当該ScopeのEvidenceを検証して問題なしとしたか。Valid以外は保証の根拠にならない。",
  observation: "Test Runnerの出力から観測できた結果。Gate未検証のScopeでは「診断観測（未検証）」。",
  guarantee: "Guaranteeの必須Caseが、検証済みEvidenceで全件確認できたか。Violation Observed は失敗を観測したという意味で、Product違反かTest・基盤の問題かは判定していない。",
  merge: "このReportはGitHubのMerge状態を取得しない。Merge可否はRuleset（最新Revision・Branch状態を含む）が決める。",
} as const;

export function formatDuration(milliseconds: number | undefined): string {
  if (milliseconds === undefined) return "—";
  if (milliseconds < 1000) return Math.round(milliseconds) + " ms";
  const seconds = milliseconds / 1000;
  if (seconds < 60) return seconds.toFixed(1) + " s";
  return Math.floor(seconds / 60) + " m " + Math.round(seconds % 60) + " s";
}

export const shortSha = (sha: string) => sha.slice(0, 7);

// 同じ問題か（JSONから読み直したReportでも比較できるよう、オブジェクトの同一性ではなくコードと出どころで比べる）。
export const sameFailure = (left: {code: string; origin: string} | undefined, right: {code: string; origin: string} | undefined) =>
  left !== undefined && right !== undefined && left.code === right.code && left.origin === right.origin;

// リンクとして出力してよいURLか。https の GitHub 上のURLだけを許可する（javascript: などを出さない）。
export function safeLinkUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._\/-]*)?$/.test(value) ? value : undefined;
}
