// G-01: pure decision over reviewed expected IDs and normalized observations.
// The collector owns report parsing, trust, scope and execution identity.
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

// Only own data properties of plain JSON-like records are accepted. No getters,
// coercion or inherited result fields. Proxy/adversarial executable objects are
// outside the collector's JSON-data contract.
function record(value: unknown): Result | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes("id") || !keys.includes("status")) return;
  const id = Object.getOwnPropertyDescriptor(value, "id");
  const status = Object.getOwnPropertyDescriptor(value, "status");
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
    // Unknown IDs/raw values must never be echoed. Known IDs are from the
    // reviewed expected set; G-03 remains responsible for final projection.
    if (!reasons.some(r => r.code === code && r.id === id))
      reasons.push(id === undefined ? {code} : {code,id});
  };
  const finish = (): Decision => ({
    pass: reasons.length === 0,
    reasons: reasons.sort((a,b) => {
      const x = a.code + ":" + (a.id ?? "");
      const y = b.code + ":" + (b.id ?? "");
      return x < y ? -1 : x > y ? 1 : 0;
    }),
  });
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
      add("UNEXPECTED_RESULT");
      continue;
    }
    if (seen.has(id)) add("DUPLICATE_RESULT",id);
    seen.add(id);
    if (status !== "pass") add(nonPass[status],id);
  }
  for (const id of required) if (!seen.has(id)) add("MISSING_RESULT",id);
  return finish();
}
