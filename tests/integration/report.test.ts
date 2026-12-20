import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import type {TestContext} from "node:test";
import {loadPlan} from "../../verification/gate/plan.ts";
import {generateReport, writeReport} from "../../verification/report/cli.ts";
import {renderAiContext} from "../../verification/report/ai-context.ts";
import {renderHtml} from "../../verification/report/html.ts";
import {renderMarkdown} from "../../verification/report/markdown.ts";
import type {QualityReport} from "../../verification/report/model.ts";
import {postgresImage} from "../../src/infrastructure/lab-db.ts";

// I-07 → G-04: 実際の Quality Gate（ci.ts prepare / ci.ts gate）と Report CLI（verification/report/cli.ts）を
// サブプロセスで順に実行し、Collector → Gate → Reporting の責務境界を確認する。
// - 期待値はレビュー済みの scopes.json と Manifest から導出する（件数をハードコードしない）。
// - Evidenceは一時ディレクトリ上の合成ファイル。Docker・ネットワーク・GitHub APIは使わない。
// - 各Caseは正常対照（全Scope成功・Gate PASS）から1か所だけ変えて、Reportの表示を確認する。
// - Gateの判定の正しさは I-06 / U-02 の範囲。ここでは「Gateの判定をReportが正しく写すか」だけを見る。

const plan = loadPlan(path => readFileSync(path));
const totalRequired = plan.reduce((total, scope) => total + scope.cases.length, 0);
const ctx = {
  GITHUB_SHA: "c".repeat(40),
  GITHUB_RUN_ID: "456",
  GITHUB_RUN_ATTEMPT: "2",
  GITHUB_REPOSITORY: "owner/lab",
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_EVENT_NAME: "pull_request",
};
const execution = {repository: ctx.GITHUB_REPOSITORY, commit: ctx.GITHUB_SHA, runId: ctx.GITHUB_RUN_ID, attempt: ctx.GITHUB_RUN_ATTEMPT};

const block = (n: number, name: string, indent = "", ok = true, yaml = "") =>
  indent + "# Subtest: " + name + "\n" + indent + (ok ? "ok " : "not ok ") + n + " - " + name + "\n"
  + indent + "  ---\n" + indent + "  duration_ms: 1.5\n" + yaml + indent + "  ...\n";
const totals = (n: number, fail = 0) =>
  "# tests " + n + "\n# suites 0\n# pass " + (n - fail) + "\n# fail " + fail + "\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 25\n";

function run(script: string, args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, ["--experimental-strip-types", script, ...args], {
    encoding: "utf8",
    timeout: 30000,
    env: {PATH: process.env.PATH ?? "", ...ctx, ...env},
  });
}

const allSucceeded = () => Object.fromEntries(plan.map(scope => [scope.plan.job, {result: "success", outputs: {}}]));

function pipeline(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "report-pipeline-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const input = join(root, "input");
  const dirOf = (job: string, attempt = ctx.GITHUB_RUN_ATTEMPT) => join(input, "evidence-" + job + "-" + ctx.GITHUB_RUN_ID + "-" + attempt);

  // 正常対照: 各Scopeを ci.ts prepare で準備し、全必須Caseが成功した合成Reportを置く。
  const writeReport = (job: string, failing: string[] = [], yaml = "") => {
    const {plan: scopePlan, cases} = plan.find(scope => scope.plan.job === job)!;
    const dir = dirOf(job);
    const write = (name: string, value: string) => writeFileSync(join(dir, name), value);
    if (scopePlan.report === "static") {
      write("static.log", "> tsc --noEmit\n");
      write("static.exit", failing.length ? "2\n" : "0\n");
      return;
    }
    const indent = scopePlan.parent ? "    " : "";
    const body = cases.map((item, index) =>
      block(index + 1, item.testName, indent, !failing.includes(item.id), failing.includes(item.id) ? yaml : "")).join("");
    const diagnostics = scopePlan.cleanup
      ? ["# PostgreSQL server_version_num=160016", ...(scopePlan.physicalReplacement ? ["# M0 real physical replacement verified"] : []), "# " + scopePlan.cleanup].map(line => line + "\n").join("")
      : "";
    write(scopePlan.report + ".tap", scopePlan.parent
      ? "TAP version 13\n# Subtest: " + scopePlan.parent + "\n" + body + "    1.." + cases.length + "\n" + diagnostics
        + "ok 1 - " + scopePlan.parent + "\n  ---\n  duration_ms: 2\n  ...\n1..1\n" + totals(cases.length + 1)
      : "TAP version 13\n" + body + diagnostics + "1.." + cases.length + "\n" + totals(cases.length, failing.length));
    write(scopePlan.report + ".exit", failing.length ? "1\n" : "0\n");
    if (scopePlan.cleanup) {
      write("postgres-image.txt", postgresImage + "\n");
      write("image-digests.json", JSON.stringify(["postgres@" + postgresImage.split("@")[1]]));
    }
  };
  for (const {plan: scopePlan} of plan) {
    const prepared = run("verification/gate/ci.ts", ["prepare", dirOf(scopePlan.job)], {GITHUB_JOB: scopePlan.job});
    assert.equal(prepared.status, 0, "ci.ts prepare requires the pinned Node runtime");
    writeReport(scopePlan.job);
  }

  let n = 0;
  // 実際のGate（ci.ts gate）で gate.json / summary.md を作る。
  const gate = (needs: unknown = allSucceeded(), transport = "success") => {
    const out = join(root, "gate-" + n++);
    mkdirSync(out);
    const result = run("verification/gate/ci.ts", ["gate", input], {GATE_NEEDS: JSON.stringify(needs), GATE_TRANSPORT: transport, GATE_OUTPUT: out});
    return {out, status: result.status};
  };
  // Report CLI を実行し、3つの出力を読む。
  const report = (gateOut: string, needs: unknown = allSucceeded(), out = join(root, "report-" + n++)) => {
    mkdirSync(out, {recursive: true});
    const result = run("verification/report/cli.ts", [], {
      GATE_NEEDS: JSON.stringify(needs),
      REPORT_GATE_OUTPUT: gateOut,
      REPORT_EVIDENCE_DIR: input,
      REPORT_OUTPUT: out,
      REPORT_GENERATED_AT: "2026-12-20T00:00:00Z",
    });
    const read = (name: string) => {
      try {
        return readFileSync(join(out, name), "utf8");
      } catch {
        return undefined;
      }
    };
    let json: QualityReport | undefined;
    try {
      json = JSON.parse(read("quality-report.json") ?? "") as QualityReport;
    } catch {
      json = undefined;
    }
    return {
      status: result.status,
      stderr: result.stderr,
      out,
      json,
      markdown: read("summary.md"),
      html: read("dashboard.html"),
    };
  };
  return {root, input, dirOf, writeReport, gate, report};
}

const scopeOf = (report: QualityReport, job: string) => report.scopes.find(scope => scope.job === job)!;
const stateOf = (report: QualityReport, id: string) => report.guarantees.find(item => item.id === id)?.state;

test("I07-01 report from real gate PASS output is consistent across JSON Markdown and HTML", t => {
  const {gate, report} = pipeline(t);
  const decision = gate();
  assert.equal(decision.status, 0);
  const {status, json, markdown, html, out} = report(decision.out);
  assert.equal(status, 0);
  assert.ok(json && markdown && html);
  assert.equal(json.gate.decision, "PASS");
  // 件数はPlanから導出した値と一致し、3つの出力で同じ値を表示する。
  assert.equal(json.totals.requiredItems, totalRequired);
  assert.equal(json.totals.verifiedItems, totalRequired);
  assert.equal(json.totals.scopeCount, plan.length);
  assert.equal(json.totals.evidenceScopes.Valid, plan.length);
  assert.ok(markdown.startsWith("# ✅ Quality Gate: PASS\n"));
  assert.ok(markdown.includes("| **" + totalRequired + " / " + totalRequired + "** |"));
  assert.ok(markdown.includes(plan.length + " / " + plan.length + " Valid"));
  // Scope表の合計行は、JSONの全体集計と同じ値を表示する。
  assert.ok(markdown.includes("| **合計** |  | **" + totalRequired + "** | **" + totalRequired + "** |  | " + plan.length + " / " + plan.length + " Success | " + plan.length + " / " + plan.length + " Valid |  |"));
  // AI向け ai-context.json も同じ Report Artifact に出て、判定・件数が JSON と一致する。Summaryから参照できる。
  const ai = JSON.parse(readFileSync(join(out, "ai-context.json"), "utf8"));
  assert.equal(ai.decision.qualityGate, json.gate.decision);
  assert.equal(ai.summary.verifiedItems, json.totals.verifiedItems);
  assert.deepEqual(ai.summary.testCases.observed, json.totals.testCaseObserved);
  assert.equal(ai.execution.runId, ctx.GITHUB_RUN_ID);
  assert.ok(markdown.includes("`ai-context.json`（AI・機械処理向けの調査Context）"));
  assert.ok(html.includes(totalRequired + ' <span class="of">/ ' + totalRequired + "</span>"));
  for (const {plan: scopePlan, cases} of plan) {
    assert.ok(markdown.includes("| `" + scopePlan.job + "` |"), scopePlan.job);
    assert.equal(scopeOf(json, scopePlan.job).verified, cases.length);
  }
  assert.ok(json.guarantees.filter(item => !item.conditional).every(item => item.state === "Verified"));
  // Guaranteeの分母は対象のものだけ。Conditional（対象外）は未確認として数えない。
  const applicable = json.guarantees.filter(item => item.state !== "Not Applicable").length;
  assert.ok(markdown.includes(applicable + " / " + applicable + " Verified"));
  assert.ok(markdown.includes("対象外: E\\-01（Conditional。Guaranteeの分母に含めていません）"));
});

test("I07-02 report from real gate job failure keeps validated scopes and diagnostic failure separate", t => {
  const {gate, report, writeReport} = pipeline(t);
  const unit = plan.find(scope => scope.plan.job === "product-unit")!;
  writeReport("product-unit", [unit.cases[1].id]);
  const needs = {...allSucceeded(), "product-unit": {result: "failure", outputs: {}}};
  const decision = gate(needs);
  assert.equal(decision.status, 1);
  const {status, json, markdown} = report(decision.out, needs);
  assert.equal(status, 0);
  assert.equal(json!.gate.decision, "FAIL");
  assert.equal(json!.failures.primary?.code, "JOB_NOT_SUCCESS");
  assert.deepEqual(json!.failures.primary?.jobs, ["product-unit"]);
  const failed = scopeOf(json!, "product-unit");
  assert.equal(failed.evidence, "Unverified");
  assert.equal(failed.observationSource, "diagnostic");
  assert.equal(failed.observed.Failed, 1);
  assert.equal(failed.verified, 0);
  assert.equal(stateOf(json!, "U-01"), "Violation Observed");
  // 失敗していないScopeは、Gateが検証済みとして扱う（このRun内での確認）。
  for (const scope of json!.scopes.filter(item => item.job !== "product-unit")) assert.equal(scope.evidence, "Valid", scope.job);
  assert.equal(json!.totals.verifiedItems, totalRequired - unit.cases.length);
  assert.ok(markdown!.startsWith("# ❌ Quality Gate: FAIL\n"));
  assert.ok(markdown!.indexOf("## 最初に確認すること") < markdown!.indexOf("## Scope別の検証状態"));
  // 最初に確認する問題を「ほかの問題」に重複して出さない。
  assert.ok(!markdown!.includes("**ほかの問題**"));
});

test("I07-03 static failure with skipped dependents is shown as one causal chain", t => {
  const {gate, report, writeReport, dirOf} = pipeline(t);
  writeReport("static", ["STATIC-TYPECHECK"]);
  // skipされたJobはArtifactを残さない。
  for (const {plan: scopePlan} of plan) if (scopePlan.job !== "static") rmSync(dirOf(scopePlan.job), {recursive: true});
  const needs = Object.fromEntries(plan.map(scope =>
    [scope.plan.job, {result: scope.plan.job === "static" ? "failure" : "skipped", outputs: {}}]));
  const {json, markdown} = report(gate(needs).out, needs);
  assert.equal(json!.gate.decision, "FAIL");
  assert.deepEqual(json!.failures.primary?.jobs[0], "static");
  assert.deepEqual(json!.failures.chain?.steps, [
    "static が Failure",
    (plan.length - 1) + " Job が Skipped（workflow上 static に依存し、実行されていない）",
    "必須Evidenceが揃わない（Evidence Valid 0 / " + plan.length + " Scope）",
    "Quality Gate: FAIL",
  ]);
  // 8つの独立した不具合のようには見せない: 最初に確認するのは static 1つ。
  assert.equal(json!.failures.items.filter(item => item.origin === "gate").length, 1);
  // skipされたJobにArtifactがないのは結果であり、別の問題として数えない。
  assert.equal(json!.failures.items.length, 1);
  assert.equal(stateOf(json!, "S-01"), "Violation Observed");
  assert.equal(json!.totals.verifiedItems, 0);
  assert.ok(markdown!.includes("## 観測された経過"));
});

test("I07-04 missing artifact is shown as missing and nothing is verified", t => {
  const {gate, report, dirOf, root} = pipeline(t);
  renameSync(dirOf("http-port"), join(root, "removed"));
  const {json} = report(gate().out);
  assert.equal(json!.gate.decision, "FAIL");
  assert.equal(json!.failures.primary?.code, "TRANSPORT_FAILED");
  assert.equal(scopeOf(json!, "http-port").evidence, "Missing");
  // 現行Gateは集合全体を拒否する。Reportingが一部Scopeを保証成立と判断しない。
  assert.equal(json!.totals.evidenceScopes.Valid, 0);
  assert.equal(json!.totals.verifiedItems, 0);
  assert.ok(json!.guarantees.every(item => item.state === "Unverified" || item.state === "Not Applicable"));
  assert.equal(json!.failures.chain?.steps[1], "http-port のArtifactを当該Attemptで観測できない");
});

test("I07-05 stale attempt evidence is not mixed into the current report", t => {
  const {gate, report, dirOf, writeReport} = pipeline(t);
  // 旧Attempt（1）のディレクトリに失敗した結果を置く。Reportは当該Attempt（2）のものだけを読む。
  const unit = plan.find(scope => scope.plan.job === "product-unit")!;
  cpSync(dirOf("product-unit"), dirOf("product-unit", "1"), {recursive: true});
  writeReport("product-unit", [unit.cases[0].id]);
  renameSync(dirOf("product-unit"), dirOf("product-unit") + "-tmp");
  renameSync(dirOf("product-unit", "1"), dirOf("product-unit"));
  renameSync(dirOf("product-unit") + "-tmp", dirOf("product-unit", "1"));
  // 当該Attemptの名前に、識別情報が旧Attemptのrun.jsonを置く。
  const identity = join(dirOf("gate-unit"), "run.json");
  writeFileSync(identity, readFileSync(identity, "utf8").replace('"attempt": "2"', '"attempt": "1"'));
  const {json, out} = report(gate().out);
  assert.equal(json!.gate.decision, "FAIL");
  const unitScope = scopeOf(json!, "product-unit");
  assert.equal(unitScope.observed.Failed, 0);
  assert.ok(json!.cases.filter(item => item.job === "product-unit").every(item => item.observation === "Passed" && !item.verified));
  const stale = scopeOf(json!, "gate-unit");
  assert.equal(stale.observationNote, "IDENTITY_NOT_CURRENT");
  assert.equal(stale.observed["Not Observed"], stale.required);
  // AI向け Context も同じ Report の投影なので、旧Attemptの失敗を持ち込まず、観測に使わなかった理由を書く。
  const ai = JSON.parse(readFileSync(join(out, "ai-context.json"), "utf8"));
  assert.equal(ai.execution.attempt, ctx.GITHUB_RUN_ATTEMPT);
  assert.ok(ai.failures.every((item: {failedCases: unknown[]}) => item.failedCases.length === 0));
  assert.ok(ai.unknowns.some((item: string) => item.startsWith("gate-unit: Artifactの識別情報が当該Run / Attemptと一致しない")));
});

test("I07-06 absent gate decision produces a report without PASS", t => {
  const {report, root} = pipeline(t);
  const empty = join(root, "no-gate-output");
  mkdirSync(empty);
  const {status, json, markdown, html} = report(empty);
  assert.equal(status, 0);
  assert.equal(json!.gate.decision, "UNAVAILABLE");
  assert.equal(json!.gate.unavailableReason, "GATE_OUTPUT_MISSING");
  assert.equal(json!.totals.verifiedItems, 0);
  assert.ok(markdown!.startsWith("# ⚠️ Quality Gate: 判定未生成\n"));
  assert.ok(!html!.includes("Quality Gate: PASS"));
});

test("I07-07 report write failure exits nonzero without touching gate files", t => {
  const {gate, report, root} = pipeline(t);
  const decision = gate();
  const before = readFileSync(join(decision.out, "gate.json"));
  const existing = join(root, "existing-output");
  mkdirSync(existing);
  writeFileSync(join(existing, "quality-report.json"), "previous");
  const result = report(decision.out, allSucceeded(), existing);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "QUALITY_REPORT_FAILED\n");
  assert.equal(readFileSync(join(existing, "quality-report.json"), "utf8"), "previous");
  const notDirectory = join(root, "not-a-directory");
  writeFileSync(notDirectory, "file");
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "verification/report/cli.ts"], {
    encoding: "utf8",
    timeout: 30000,
    env: {PATH: process.env.PATH ?? "", ...ctx, REPORT_GATE_OUTPUT: decision.out, REPORT_EVIDENCE_DIR: root, REPORT_OUTPUT: notDirectory},
  });
  assert.equal(run.status, 1);
  assert.equal(run.stderr, "QUALITY_REPORT_FAILED\n");
  assert.deepEqual(readFileSync(join(decision.out, "gate.json")), before);
  assert.deepEqual(readdirSync(decision.out).sort(), ["gate.json", "summary.md"]);
  // AI向け Context を作れなかった場合も、Human Interface（JSON・Summary・Dashboard）は出力し、
  // ai-context.json が取得できるかのようには書かない。
  const withoutAi = join(root, "without-ai");
  mkdirSync(withoutAi);
  const generated = generateReport({
    source: "ci", generatedAt: "2026-12-20T00:00:00Z", execution, readRepositoryFile: path => readFileSync(path),
    evidenceDirectory: join(root, "input"), gateOutputDirectory: decision.out, needs: JSON.stringify(allSucceeded()),
  });
  writeReport(generated, withoutAi, {dashboardArtifact: "quality-report-456-2"}, null);
  assert.deepEqual(readdirSync(withoutAi).sort(), ["dashboard.html", "quality-report.json", "summary.md"]);
  assert.ok(!readFileSync(join(withoutAi, "summary.md"), "utf8").includes("ai-context.json"));
  // 生成できても保存できなかった場合（ここでは同名のファイルが既にある）: 既存のファイルを上書きせず、
  // Human Interface は書き、Summary は保存できなかった ai-context.json を案内しない。
  const notSaved = join(root, "ai-not-saved");
  mkdirSync(notSaved);
  writeFileSync(join(notSaved, "ai-context.json"), "previous");
  writeReport(generated, notSaved, {dashboardArtifact: "quality-report-456-2"});
  assert.equal(readFileSync(join(notSaved, "ai-context.json"), "utf8"), "previous");
  assert.deepEqual(readdirSync(notSaved).sort(), ["ai-context.json", "dashboard.html", "quality-report.json", "summary.md"]);
  assert.ok(!readFileSync(join(notSaved, "summary.md"), "utf8").includes("ai-context.json"));
  // 保存できた場合だけ Summary に載る（対照）。
  const saved = join(root, "ai-saved");
  mkdirSync(saved);
  writeReport(generated, saved, {dashboardArtifact: "quality-report-456-2"});
  assert.ok(readFileSync(join(saved, "summary.md"), "utf8").includes("`ai-context.json`（AI・機械処理向けの調査Context）"));
});

test("I07-08 report CLI does not modify gate input or output", t => {
  const {gate, report, input} = pipeline(t);
  const digest = (dir: string) => {
    const hash = createHash("sha256");
    for (const entry of readdirSync(dir, {recursive: true, withFileTypes: true}).sort((a, b) =>
      join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
      const path = join(entry.parentPath, entry.name);
      hash.update(path);
      if (entry.isFile()) hash.update(readFileSync(path));
    }
    return hash.digest("hex");
  };
  const first = gate();
  const beforeInput = digest(input);
  const beforeOutput = digest(first.out);
  assert.equal(report(first.out).status, 0);
  assert.equal(digest(input), beforeInput);
  assert.equal(digest(first.out), beforeOutput);
  // Report実行後にGateを再実行しても、判定は byte 単位で同じ（Reportingは判定に影響しない）。
  const second = gate();
  assert.deepEqual(readFileSync(join(second.out, "gate.json")), readFileSync(join(first.out, "gate.json")));
});

test("I07-09 actual repository plan and design documents produce consistent traceability", t => {
  const {gate, input} = pipeline(t);
  const decision = gate();
  const report = generateReport({
    source: "ci",
    generatedAt: "2026-12-20T00:00:00Z",
    execution,
    readRepositoryFile: path => readFileSync(path),
    evidenceDirectory: input,
    gateOutputDirectory: decision.out,
    needs: JSON.stringify(allSucceeded()),
  });
  // Manifestが参照するGuaranteeはすべて設計資料にあり、Conditional以外はすべて必須Caseを持つ。
  const referenced = new Set(plan.flatMap(scope => scope.cases.flatMap(item => item.guarantees)));
  const mapped = new Set(report.guarantees.map(item => item.id));
  for (const id of referenced) assert.ok(mapped.has(id), id);
  for (const item of report.guarantees) {
    if (item.conditional) assert.equal(item.state, "Not Applicable", item.id);
    else assert.ok(item.required > 0, item.id);
    assert.ok(item.risks.every(risk => report.traceability.risks.some(entry => entry.id === risk)), item.id);
    assert.ok(item.contracts.every(contract => report.traceability.contracts.some(entry => entry.id === contract)), item.id);
  }
  assert.ok(report.layers.some(layer => layer.testLayer === "E2E" && layer.conditional));
  // Infrastructure Safety は Guarantee IDを作らずに別枠で表示する。
  assert.deepEqual(report.nonGuaranteeScopes.map(item => item.job), ["safety"]);
  // 設計資料へのリンクは当該Commitに固定し、そのCommitに存在しない資料へのリンクは作らない。
  const base = "https://github.com/" + execution.repository + "/blob/" + execution.commit + "/";
  assert.equal(report.traceability.documents["Reporting contract"], base + "docs/reporting-contract.md");
  const withoutContract = generateReport({
    source: "ci",
    generatedAt: "2026-12-20T00:00:00Z",
    execution,
    readRepositoryFile: path => {
      if (path === "docs/reporting-contract.md") throw Error("not in this commit");
      return readFileSync(path);
    },
    evidenceDirectory: input,
    gateOutputDirectory: decision.out,
    needs: JSON.stringify(allSucceeded()),
  });
  assert.ok(!Object.hasOwn(withoutContract.traceability.documents, "Reporting contract"));
  assert.ok(Object.values(withoutContract.traceability.documents).every(url => url.startsWith(base)));
});

test("I07-10 raw report content and secret markers never reach report outputs", t => {
  const {gate, report, writeReport, dirOf} = pipeline(t);
  const unit = plan.find(scope => scope.plan.job === "product-unit")!;
  writeReport("product-unit", [unit.cases[0].id], "  error: 'synthetic-secret password=hunter2 postgres://user:pw@host/db'\n");
  // 未知のTest名（Manifestにない名前）にも秘密値を入れる。
  const tap = join(dirOf("product-unit"), "unit.tap");
  writeFileSync(tap, readFileSync(tap, "utf8").replace("TAP version 13\n", "TAP version 13\n# Subtest: synthetic-secret extra\nnot ok 99 - synthetic-secret extra\n"));
  const needs = {...allSucceeded(), "product-unit": {result: "failure", outputs: {}}};
  const {json, markdown, html, out} = report(gate(needs).out, needs);
  assert.equal(scopeOf(json!, "product-unit").observed.Failed, 1);
  // AI向け ai-context.json にも、Raw出力・未知のTest名・秘密値を出さない。
  const aiText = readFileSync(join(out, "ai-context.json"), "utf8");
  for (const output of [JSON.stringify(json), markdown!, html!, aiText]) {
    assert.ok(!output.includes("synthetic-secret"));
    assert.ok(!output.includes("hunter2"));
    assert.ok(!output.includes("postgres://"));
  }
});

test("I07-11 report artifact link is shown only for a saved artifact of the same run", () => {
  // workflow の「Publish report location」step と同じ入力（環境変数）で、実際のCLIを実行する。
  const notice = (env: Record<string, string>) => spawnSync(process.execPath, ["--experimental-strip-types", "verification/report/artifact-notice.ts"], {
    encoding: "utf8",
    timeout: 30000,
    env: {PATH: process.env.PATH ?? "", GITHUB_REPOSITORY: "owner/lab", GITHUB_RUN_ID: "456", REPORT_ARTIFACT_NAME: "quality-report-456-2", ...env},
  });
  const saved = notice({REPORT_ARTIFACT_OUTCOME: "success", REPORT_ARTIFACT_URL: "https://github.com/owner/lab/actions/runs/456/artifacts/789"});
  assert.equal(saved.status, 0);
  assert.equal(saved.stdout, "✅ Report Artifact を保存しました: [quality\\-report\\-456\\-2](https://github.com/owner/lab/actions/runs/456/artifacts/789)（ダウンロードにはGitHubへのサインインが必要です）\n");
  // 別Run・別Repository・想定外の形式のURLにはリンクしない（保存したことだけを書く）。
  for (const url of [
    "https://github.com/owner/lab/actions/runs/999/artifacts/789",
    "https://github.com/other/lab/actions/runs/456/artifacts/789",
    "https://github.com/owner/lab/actions/runs/456/artifacts/789?x=1",
    "javascript:alert(1)",
    "",
  ]) {
    const result = notice({REPORT_ARTIFACT_OUTCOME: "success", REPORT_ARTIFACT_URL: url});
    assert.equal(result.status, 0);
    assert.ok(!result.stdout.includes("]("), url);
    assert.ok(result.stdout.includes("Artifacts一覧"), url);
  }
  // 保存に失敗した（またはskipされた）場合は、取得できるかのように書かない。
  for (const outcome of ["failure", "skipped", ""]) {
    const result = notice({REPORT_ARTIFACT_OUTCOME: outcome, REPORT_ARTIFACT_URL: "https://github.com/owner/lab/actions/runs/456/artifacts/789"});
    assert.equal(result.status, 0);
    assert.ok(result.stdout.startsWith("⚠️ Report Artifact `quality-report-456-2` は保存されていません"));
    assert.ok(!result.stdout.includes("]("));
  }
  // 入力のContextが不正なら何も書かずに非0で終わる（固定の文字列だけを出す）。
  const invalid = notice({REPORT_ARTIFACT_NAME: "evil<script>", REPORT_ARTIFACT_OUTCOME: "success"});
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
  assert.equal(invalid.stderr, "REPORT_ARTIFACT_NOTICE_FAILED\n");
});

test("I07-12 committed snapshots from earlier phases still render without guessing new fields", () => {
  // Phase 5 / 5.1 の Snapshot（docs/evidence/phase5/）には Phase 5.2 の項目（Test Case別の観測集計など）がない。
  // 新しいFormatterでも読めること、判定を変えないこと、ない項目を推測で数えないことを確認する。
  const index = JSON.parse(readFileSync("docs/evidence/phase5/index.json", "utf8"));
  const files = index.runs.flatMap((run: {file?: string}) => run.file ? [run.file] : []);
  assert.ok(files.length >= 4);
  for (const file of files) {
    const snapshot: QualityReport = JSON.parse(readFileSync(join("docs/evidence/phase5", file), "utf8"));
    assert.equal(snapshot.totals.testCaseObserved, undefined, file);
    const markdown = renderMarkdown(snapshot);
    const gate = snapshot.gate.decision === "PASS" ? "✅ Quality Gate: PASS" : "❌ Quality Gate: FAIL";
    assert.ok(markdown.startsWith("# " + gate + "\n"), file);
    assert.ok(markdown.includes("**" + snapshot.totals.verifiedItems + " / " + snapshot.totals.requiredItems + "** 保証確認済み"), file);
    // Test Case別の集計がないSnapshotでは、実行結果の表を推測で作らない。
    assert.ok(!markdown.includes("| Test Case |"), file);
    assert.ok(renderHtml(snapshot).includes("Quality Gate: " + snapshot.gate.decision), file);
    const ai = JSON.parse(renderAiContext(snapshot));
    assert.equal(ai.decision.qualityGate, snapshot.gate.decision, file);
    assert.equal(ai.summary.testCases.observed, null, file);
  }
});
