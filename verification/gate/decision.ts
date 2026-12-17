// G-01: Pure Decision。
// レビュー済みの期待集合（必須Case ID）と、正規化済みの観測結果だけを受け取り、
// 合否と固定のReason Codeを返す。
// 担当しないこと: Reportの解析、Artifactの信頼性、Commit / Run / Attemptとの紐付け
// （collector.ts = G-02）、診断の出力（cli.ts = G-03）。
// I/O・環境変数・時刻に依存しないため、判定の意味をUnit Test（U-02）だけで固定できる。
export type Status = "pass" | "fail" | "skip" | "cancelled" | "invalid";
export type Result = Readonly<{ id: string; status: Status }>;
export type ReasonCode =
  | "INVALID_EXPECTED_SET" | "DUPLICATE_EXPECTED_ID"
  | "INVALID_RESULTS" | "INVALID_RESULT" | "DUPLICATE_RESULT"
  | "UNEXPECTED_RESULT" | "MISSING_RESULT"
  | "FAILED_RESULT" | "SKIPPED_RESULT" | "CANCELLED_RESULT" | "INVALID_STATUS";
export type Reason = Readonly<{ code: ReasonCode; id?: string }>;
export type Decision = Readonly<{ pass: boolean; reasons: readonly Reason[] }>;

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const isId = (value: unknown): value is string =>
  typeof value === "string" && idPattern.test(value) && !/\s/.test(value);
const isStatus = (value: unknown): value is Status =>
  value === "pass" || value === "fail" || value === "skip" ||
  value === "cancelled" || value === "invalid";

// 観測結果1件を検証する。受け付けるのは、id / status の2つだけを
// 自身のデータプロパティとして持つ素のJSON風Objectに限る。
// getter・継承プロパティ・型変換を経由した値は、観測結果として信用しない。
// Proxyなど実行可能な敵対的Objectへの耐性は、collectorのJSONデータContractの範囲外。
function record(value: unknown): Result | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes("id") || !keys.includes("status")) return;
  const id = Object.getOwnPropertyDescriptor(value, "id");
  const status = Object.getOwnPropertyDescriptor(value, "status");
  // getterは呼び出さない（"value" in descriptor でデータプロパティだけを読む）。
  if (!id || !status || !("value" in id) || !("value" in status)) return;
  if (!isId(id.value) || !isStatus(status.value)) return;
  return {id: id.value, status: status.value};
}

const nonPass: Record<Exclude<Status, "pass">, ReasonCode> = {
  fail: "FAILED_RESULT",
  skip: "SKIPPED_RESULT",
  cancelled: "CANCELLED_RESULT",
  invalid: "INVALID_STATUS",
};

export function decide(expected: unknown, observed: unknown): Decision {
  const reasons: Reason[] = [];
  const add = (code: ReasonCode, id?: string) => {
    // 未知のIDや入力値は診断に出さない（観測側の値は信頼できない文字列を含み得る）。
    // 出してよいIDは、レビュー済みの期待集合に含まれるものだけ。
    // 同じcode / IDの組は1回だけ記録する。
    if (!reasons.some(reason => reason.code === code && reason.id === id))
      reasons.push(id === undefined ? {code} : {code,id});
  };
  // 入力の並び順に依存しない決定的な診断にするため、code→IDの順に並べる。
  const finish = (): Decision => ({
    pass: reasons.length === 0,
    reasons: reasons.sort((left,right) => {
      const leftKey = left.code + ":" + (left.id ?? "");
      const rightKey = right.code + ":" + (right.id ?? "");
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    }),
  });

  // 1. 期待集合（レビュー済みの必須Case ID）を検証する。
  //    期待集合が空・不正・重複なら、観測結果を見る前に失敗とする（Fail-closed）。
  //    空の期待集合を許すと「何も検証しない」状態がPASSになってしまう。
  if (!Array.isArray(expected) || expected.length === 0) {
    add("INVALID_EXPECTED_SET");
    return finish();
  }
  const required = new Set<string>();
  for (const id of expected) {
    if (!isId(id)) add("INVALID_EXPECTED_SET");
    else if (required.has(id)) add("DUPLICATE_EXPECTED_ID");
    else required.add(id);
  }
  if (reasons.length) return finish();

  // 2. 観測結果を1件ずつ照合する。
  //    件数の一致では判定しない。欠落と想定外が同数あると件数は一致してしまうため、
  //    必須IDごとに「pass がちょうど1件」あることを求める。
  if (!Array.isArray(observed)) {
    add("INVALID_RESULTS");
    return finish();
  }
  const seen = new Set<string>();
  for (const item of observed) {
    const result = record(item);
    if (!result) {
      add("INVALID_RESULT");
      continue;
    }
    const {id,status} = result;
    if (!required.has(id)) {
      // 想定外のIDは件数だけで表し、ID自体は出力しない。
      add("UNEXPECTED_RESULT");
      continue;
    }
    if (seen.has(id)) add("DUPLICATE_RESULT",id);
    seen.add(id);
    if (status !== "pass") add(nonPass[status],id);
  }

  // 3. 一度も観測されなかった必須IDを欠落として記録する。
  for (const id of required) if (!seen.has(id)) add("MISSING_RESULT",id);
  return finish();
}
