// Reviewed Plan: レビュー済みの scopes.json と Manifest から、
// 「どのScope（検証Job）が、どの必須Case / Checkを担当するか」を組み立てる。
//
// Quality Gate（ci.ts）と Reporting（verification/report/）の両方がこのファイルを使う。
// 割り当て規則を1か所に置くことで、Gateが判定に使う期待集合と、Reportが表示する期待集合が
// 食い違わないようにする（二重管理をしない）。
//
// 担当しないこと: 合否判定（decision.ts）、Evidenceの検証（collector.ts）、CI環境の読み取り（ci.ts）。
// 不整合（必須でないエントリ、ID重複、件数違い、どのScopeにも属さないCase）はすべて例外にする（Fail-closed）。
import type {Case} from "./collector.ts";

// scopes.json の1エントリ（1つの検証Job）。
export type Plan = {
  job: string;
  layer: string;
  manifestName: string;
  count: number;
  report: "unit" | "integration" | "safety" | "static";
  command: string;
  parent?: string;
  cleanup?: string;
  lockfile?: boolean;
  physicalReplacement?: boolean;
};

// Manifest の1エントリ（Case または Static check）。
export type ManifestEntry = Case & {required: boolean; layer?: string};

export type ManifestSource = {bytes: Buffer; entries: ManifestEntry[]};

// 1つのScopeに割り当てられた必須Case。
export type AssignedScope = {plan: Plan; manifest: ManifestSource; cases: Case[]};

// 現行のPlan条件。Scope数とManifest一覧はレビュー対象の定数として固定する。
// Manifestを列挙しておくことで、どのScopeからも参照されないManifestの必須Caseも検出できる。
export const currentPlanRules = {
  scopeCount: 10,
  manifestNames: [
    "required-cases.json",
    "required-safety-cases.json",
    "required-gate-cases.json",
    "required-report-cases.json",
  ],
} as const;

export type PlanRules = {scopeCount: number; manifestNames: readonly string[]};

// Safety Manifest はlayerを持たないため、ファイル単位で1つのScopeに割り当てる。
const fileScopedManifest = "required-safety-cases.json";

// readFile はリポジトリルートからの相対パスを受け取り、bytesを返す。
// CIでは作業ツリー、過去Runの再構成では当時のcommit（git show）から読む。
export function loadPlan(
  readFile: (repositoryPath: string) => Buffer,
  rules: PlanRules = currentPlanRules,
): AssignedScope[] {
  const plans: Plan[] = JSON.parse(readFile("verification/gate/scopes.json").toString("utf8"));

  // すべてのManifestの必須エントリを読み、ID重複がないことを確認する。
  const requiredIds = new Set<string>();
  const sources = new Map<string, ManifestSource>();
  for (const name of rules.manifestNames) {
    const bytes = readFile("verification/" + name);
    const parsed = JSON.parse(bytes.toString("utf8"));
    const entries: ManifestEntry[] = [...(parsed.cases ?? []), ...(parsed.checks ?? [])];
    for (const entry of entries) {
      if (entry.required !== true || requiredIds.has(entry.id)) throw Error("manifest");
      requiredIds.add(entry.id);
    }
    sources.set(name, {bytes, entries});
  }

  // Scope数・Job名の一意性・件数の合計が、すべてのManifestの必須件数と一致すること。
  const totalPlanned = plans.reduce((total, plan) => total + plan.count, 0);
  if (plans.length !== rules.scopeCount
    || new Set(plans.map(plan => plan.job)).size !== rules.scopeCount
    || requiredIds.size !== totalPlanned
  ) throw Error("plan");

  // すべての必須エントリが、どれか1つのScopeだけに属すること。
  const assignedIds = new Set<string>();
  const assigned = plans.map(plan => {
    const manifest = sources.get(plan.manifestName);
    if (!manifest) throw Error("manifest");
    const entries = manifest.entries.filter(entry =>
      plan.manifestName === fileScopedManifest || entry.layer === plan.layer);
    if (entries.length !== plan.count) throw Error("count");
    const cases: Case[] = entries.map(entry => {
      // 同じCaseが2つのScopeに割り当てられると、片方の結果で保証が二重に数えられる。
      if (assignedIds.has(entry.id)) throw Error("duplicate");
      assignedIds.add(entry.id);
      return {
        id: entry.id,
        // Static checkはTAPを持たないため、表示・照合用の名前を固定で作る。
        testName: plan.report === "static" ? entry.id + " typecheck" : entry.testName,
        guarantees: entry.guarantees ?? [],
      };
    });
    return {plan, manifest, cases};
  });
  if (assignedIds.size !== requiredIds.size) throw Error("coverage");
  return assigned;
}
