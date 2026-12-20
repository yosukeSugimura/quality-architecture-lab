// Evidence Reader（Reporting側）: 1つのScopeのArtifactディレクトリを読み、表示用の観測を作る。
//
// Artifactは検証対象のJob自身が書いたファイルであり、信頼できない入力として扱う。
// - ファイルは通常ファイルだけを、上限サイズ以内で読む（symlinkは読まない）。
// - run.json の識別情報が当該 Commit / Run / Attempt / Job と完全一致しない場合、
//   そのディレクトリの観測は使わない（古いAttemptや別RunのEvidenceを混同しない）。
// - ここでの観測は Gate の検証とは無関係。Gate が検証済みとしたかどうかは build.ts が gate.json から決める。
//
// 担当しないこと: Evidenceの合否（collector.ts）、状態の集計（build.ts）。
import {lstatSync, readFileSync} from "node:fs";
import {join} from "node:path";
import type {AssignedScope} from "../gate/plan.ts";
import type {ExecutionContext} from "./model.ts";
import {observeStaticExit, observeTap} from "./tap-observation.ts";
import type {TapCaseObservation} from "./tap-observation.ts";

export type ScopeObservation = {
  artifactObserved: boolean;
  identityCurrent: boolean;
  readable: boolean;
  // testName → 観測。
  cases: Map<string, TapCaseObservation>;
  testDurationMs?: number;
  node?: string;
  postgresServerVersion?: string;
  postgresImage?: string;
};

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function readBounded(path: string): string | undefined {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return undefined;
    const content = readFileSync(path);
    if (content.length > MAX_FILE_BYTES) return undefined;
    return new TextDecoder("utf-8", {fatal: true}).decode(content);
  } catch {
    return undefined;
  }
}

function isDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

// Artifactディレクトリ名は quality-gate.yml の命名と同じ（evidence-<job>-<run>-<attempt>）。
export function evidenceDirectoryName(job: string, context: Pick<ExecutionContext, "runId" | "attempt">): string {
  return "evidence-" + job + "-" + context.runId + "-" + context.attempt;
}

export function observeScope(
  inputDirectory: string,
  assigned: AssignedScope,
  context: ExecutionContext,
): ScopeObservation {
  const {plan, cases} = assigned;
  const empty: ScopeObservation = {artifactObserved: false, identityCurrent: false, readable: false, cases: new Map()};
  const directory = join(inputDirectory, evidenceDirectoryName(plan.job, context));
  if (!isDirectory(directory)) return empty;

  // 識別情報の照合。完全一致しなければ、内容は観測として使わない。
  const identityText = readBounded(join(directory, "run.json"));
  let identity: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = identityText === undefined ? undefined : JSON.parse(identityText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) identity = parsed as Record<string, unknown>;
  } catch {
    identity = undefined;
  }
  const identityCurrent = identity !== undefined
    && identity.commit === context.commit
    && identity.runId === context.runId
    && identity.attempt === context.attempt
    && identity.job === plan.job;
  if (!identityCurrent) return {...empty, artifactObserved: true};

  const observation: ScopeObservation = {artifactObserved: true, identityCurrent: true, readable: false, cases: new Map()};
  if (typeof identity?.node === "string" && /^v[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/.test(identity.node)) {
    observation.node = identity.node;
  }

  if (plan.report === "static") {
    const exitText = readBounded(join(directory, "static.exit"));
    if (exitText === undefined) return observation;
    observation.readable = true;
    observation.cases.set(cases[0].testName, {observation: observeStaticExit(exitText)});
    return observation;
  }

  const tapText = readBounded(join(directory, plan.report + ".tap"));
  if (tapText === undefined) return observation;
  const tap = observeTap(tapText, new Set(cases.map(item => item.testName)), plan.parent);
  observation.readable = true;
  observation.cases = tap.cases;
  if (tap.durationMs !== undefined) observation.testDurationMs = tap.durationMs;
  if (tap.postgresServerVersion !== undefined) observation.postgresServerVersion = tap.postgresServerVersion;

  const image = readBounded(join(directory, "postgres-image.txt"))?.trim();
  if (image !== undefined && /^postgres:[0-9.]+@sha256:[a-f0-9]{64}$/.test(image)) observation.postgresImage = image;
  return observation;
}
