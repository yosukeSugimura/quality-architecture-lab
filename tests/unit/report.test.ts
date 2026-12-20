import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import type {AssignedScope} from "../../verification/gate/plan.ts";
import {buildReport, readGateRecord} from "../../verification/report/build.ts";
import type {BuildInput, JobRecord} from "../../verification/report/build.ts";
import {jobsFromNeeds} from "../../verification/report/cli.ts";
import type {ScopeObservation} from "../../verification/report/evidence.ts";
import {collectorCodes, failureClassPriority, gateFailureGuide, guideFor} from "../../verification/report/failure-classes.ts";
import {analyzeHistory} from "../../verification/report/history.ts";
import {dashboardScript, escapeHtml, renderHtml} from "../../verification/report/html.ts";
import {escapeMarkdown, renderMarkdown} from "../../verification/report/markdown.ts";
import type {CaseObservation, QualityReport} from "../../verification/report/model.ts";
import {observeTap} from "../../verification/report/tap-observation.ts";
import {parseTraceability} from "../../verification/report/traceability.ts";
import type {Traceability} from "../../verification/report/traceability.ts";

// U-03 → G-04: Reporting Projection の意味を、小さな合成入力で1つの失敗分類につき1件ずつ固定する。
// - 入力は Plan・Traceability・gate.json・Job状態・観測をすべて合成し、I/Oを使わない。
// - 実際のGate出力・Artifact・CLIとの接続は I-07（tests/integration/report.test.ts）の範囲。
// - Gateの判定そのもの（U-02 / I-06）はここで繰り返さない。Reportがその判定をどう写すかだけを見る。

const execution = {repository: "owner/lab", commit: "a".repeat(40), runId: "100", attempt: "2"};
const context = {commit: execution.commit, runId: execution.runId, attempt: execution.attempt};

type CaseSpec = {id: string; guarantees: string[]};
function scope(job: string, layer: string, manifestName: string, report: AssignedScope["plan"]["report"], specs: CaseSpec[]): AssignedScope {
  return {
    plan: {job, layer, manifestName, count: specs.length, report, command: "synthetic"},
    manifest: {bytes: Buffer.from("{}"), entries: []},
    cases: specs.map(spec => ({id: spec.id, testName: spec.id + " synthetic", guarantees: spec.guarantees})),
  };
}

// 4 Scope・6必須項目。I01-01 は I-01 と I-03 の両方に対応する（重複計上の確認用）。
const plan: AssignedScope[] = [
  scope("static", "static", "required-cases.json", "static", [{id: "STATIC-TYPECHECK", guarantees: ["S-01"]}]),
  scope("product-unit", "unit", "required-cases.json", "unit", [{id: "U01-01", guarantees: ["U-01"]}, {id: "U01-02", guarantees: ["U-01"]}]),
  scope("http-port", "integration-http-port", "required-cases.json", "integration", [{id: "I01-01", guarantees: ["I-01", "I-03"]}, {id: "I03-01", guarantees: ["I-03"]}]),
  scope("safety", "infrastructure-safety", "required-safety-cases.json", "safety", [{id: "M0-01", guarantees: []}]),
];

const traceability: Traceability = {
  guarantees: [
    {id: "S-01", risks: ["R-02"], contracts: ["C-03"], primaryLayer: "Static", conditional: false},
    {id: "U-01", risks: ["R-02"], contracts: ["C-03"], primaryLayer: "Unit", conditional: false},
    {id: "I-01", risks: ["R-01"], contracts: ["C-01"], primaryLayer: "HTTP Integration", conditional: false},
    {id: "I-03", risks: ["R-03"], contracts: ["C-07"], primaryLayer: "HTTP + real DB", conditional: false},
    {id: "E-01", risks: ["R-09"], contracts: ["C-09"], primaryLayer: "Browser E2E", conditional: true},
  ],
  risks: [{id: "R-01", description: "risk", priority: "High"}],
  contracts: [{id: "C-01", summary: "contract"}],
};

function observed(job: string, observation: CaseObservation = "Passed"): ScopeObservation {
  const assigned = plan.find(item => item.plan.job === job)!;
  return {
    artifactObserved: true,
    identityCurrent: true,
    readable: true,
    cases: new Map(assigned.cases.map(item => [item.testName, {observation}])),
  };
}

const allJobs = (state: JobRecord["state"] = "Success") =>
  Object.fromEntries(plan.map(item => [item.plan.job, {state}])) as Record<string, JobRecord>;
const allObserved = () => Object.fromEntries(plan.map(item => [item.plan.job, observed(item.plan.job)]));
const pass = {context, pass: true, issues: [], omitted: 0};

function build(overrides: Partial<BuildInput> = {}): QualityReport {
  return buildReport({
    source: "ci",
    generatedAt: "2026-12-20T00:00:00Z",
    execution,
    plan,
    traceability,
    gateOutput: pass,
    jobs: allJobs(),
    observations: allObserved(),
    documents: {},
    ...overrides,
  });
}

const stateOf = (report: QualityReport, id: string) => report.guarantees.find(item => item.id === id)?.state;
const scopeOf = (report: QualityReport, job: string) => report.scopes.find(item => item.job === job)!;

test("U03-01 gate PASS projects every required item as verified exactly once", () => {
  const report = build();
  assert.equal(report.gate.decision, "PASS");
  assert.equal(report.totals.requiredItems, 6);
  assert.equal(report.totals.staticChecks, 1);
  assert.equal(report.totals.testCases, 5);
  assert.equal(report.totals.verifiedItems, 6);
  assert.equal(report.totals.unverifiedItems, 0);
  assert.deepEqual(report.totals.evidenceScopes, {Valid: 4, Missing: 0, Invalid: 0, Unverified: 0});
  assert.ok(report.cases.every(item => item.verified && item.source === "gate-validated"));
  assert.equal(report.failures.items.length, 0);
});

test("U03-02 gate FAIL marks only unlisted scopes valid", () => {
  const report = build({
    gateOutput: {context, pass: false, omitted: 0, issues: [
      {code: "JOB_NOT_SUCCESS", job: "product-unit"},
      {code: "RUNTIME_MISMATCH", job: "safety"},
    ]},
    jobs: {...allJobs(), "product-unit": {state: "Failure"}},
  });
  assert.equal(report.gate.decision, "FAIL");
  assert.equal(scopeOf(report, "static").evidence, "Valid");
  assert.equal(scopeOf(report, "http-port").evidence, "Valid");
  // JOB_NOT_SUCCESS: GateはArtifactを見ていない → 未検証。RUNTIME_MISMATCH: Gateが読んで不正と判断 → Invalid。
  assert.equal(scopeOf(report, "product-unit").evidence, "Unverified");
  assert.equal(scopeOf(report, "safety").evidence, "Invalid");
  assert.equal(report.totals.verifiedItems, 3);
});

test("U03-03 unattributable or omitted gate issues leave every scope unverified", () => {
  for (const gateOutput of [
    {context, pass: false, omitted: 3, issues: [{code: "JOB_NOT_SUCCESS", job: "static"}]},
    {context, pass: false, omitted: 0, issues: [{code: "INVALID_PLAN"}]},
    {context, pass: false, omitted: 0, issues: [{code: "JOB_NOT_SUCCESS", job: "not-in-plan"}]},
  ]) {
    const report = build({gateOutput});
    assert.equal(report.gate.decision, "FAIL");
    assert.equal(report.gate.attributable, false);
    assert.equal(report.totals.evidenceScopes.Valid, 0);
    assert.equal(report.totals.verifiedItems, 0);
    // 計画にないJob名は表示に出さない。
    assert.ok(!JSON.stringify(report).includes("not-in-plan"));
  }
});

test("U03-04 missing malformed or foreign gate output is never shown as PASS", () => {
  const cases: [unknown, string][] = [
    [undefined, "GATE_OUTPUT_MISSING"],
    ["unparseable", "GATE_OUTPUT_INVALID"],
    [{context, pass: true, issues: [{code: "JOB_NOT_SUCCESS", job: "static"}], omitted: 0}, "GATE_OUTPUT_INVALID"],
    [{context, pass: false, issues: [], omitted: 0}, "GATE_OUTPUT_INVALID"],
    [{context: {...context, attempt: "1"}, pass: true, issues: [], omitted: 0}, "GATE_CONTEXT_MISMATCH"],
    [{context: {...context, commit: "b".repeat(40)}, pass: true, issues: [], omitted: 0}, "GATE_CONTEXT_MISMATCH"],
    [{pass: true, issues: [], omitted: 0}, "GATE_CONTEXT_MISMATCH"],
  ];
  for (const [gateOutput, reason] of cases) {
    const report = build({gateOutput});
    assert.equal(report.gate.decision, "UNAVAILABLE");
    assert.equal(report.gate.unavailableReason, reason);
    assert.equal(report.totals.verifiedItems, 0);
    assert.equal(report.failures.primary?.code, "REPORT_GATE_DECISION_UNAVAILABLE");
    assert.equal(report.failures.primary?.origin, "report");
    const markdown = renderMarkdown(report);
    assert.ok(!markdown.includes("Quality Gate: PASS"));
    assert.ok(markdown.includes("Quality Gate: 判定未生成"));
  }
});

test("U03-05 diagnostic observations are never counted as verified", () => {
  const report = build({
    gateOutput: {context, pass: false, omitted: 0, issues: [{code: "JOB_NOT_SUCCESS", job: "http-port"}]},
    jobs: {...allJobs(), "http-port": {state: "Failure"}},
    observations: {...allObserved(), "http-port": observed("http-port", "Passed")},
  });
  const port = scopeOf(report, "http-port");
  assert.equal(port.observationSource, "diagnostic");
  assert.equal(port.observed.Passed, 2);
  assert.equal(port.verified, 0);
  assert.ok(report.cases.filter(item => item.job === "http-port").every(item => !item.verified && item.source === "diagnostic"));
  // 観測された成功（Passed）と保証確認済み（verified）は別の数として出る。
  assert.equal(report.totals.observed.Passed, 6);
  assert.equal(report.totals.verifiedItems, 4);
});

test("U03-06 guarantee states distinguish verified violation unverified and not applicable", () => {
  const failing = observed("product-unit");
  failing.cases.set("U01-02 synthetic", {observation: "Failed"});
  const report = build({
    gateOutput: {context, pass: false, omitted: 0, issues: [
      {code: "JOB_NOT_SUCCESS", job: "product-unit"},
      {code: "JOB_NOT_SUCCESS", job: "http-port"},
    ]},
    observations: {...allObserved(), "product-unit": failing, "http-port": {...observed("http-port"), readable: false, cases: new Map()}},
  });
  assert.equal(stateOf(report, "S-01"), "Verified");
  assert.equal(stateOf(report, "U-01"), "Violation Observed");
  // 失敗を観測したCaseは、未検証の診断観測として調査の手がかりに出す。
  assert.deepEqual(report.failures.primary?.observedFailedCases, ["U01-02"]);
  assert.equal(stateOf(report, "I-01"), "Unverified");
  assert.equal(stateOf(report, "E-01"), "Not Applicable");
  assert.equal(report.totals.guarantees["Not Applicable"], 1);
  // E-01 は未確認の一覧・影響範囲に出さない（欠落や失敗として扱わない）。
  assert.ok(report.failures.items.every(item => !item.affectedGuarantees.includes("E-01")));
  // Guarantee IDを持たない必須検証は別枠（Guarantee IDを作らない）。
  assert.deepEqual(report.nonGuaranteeScopes.map(item => [item.job, item.state]), [["safety", "Verified"]]);
});

test("U03-07 cases shared by guarantees are counted once in totals", () => {
  const report = build();
  assert.equal(report.cases.filter(item => item.id === "I01-01").length, 1);
  assert.equal(report.guarantees.find(item => item.id === "I-01")?.required, 1);
  assert.equal(report.guarantees.find(item => item.id === "I-03")?.required, 2);
  // Guarantee別に足すと I01-01 が2回数えられる（6）。全体件数はCase単位で数えるため、
  // Guarantee IDを持つCase 5件 + 持たないCase 1件 = 6件で、重複は含まない。
  const perGuarantee = report.guarantees.reduce((total, item) => total + item.required, 0);
  const withGuarantee = report.cases.filter(item => item.guarantees.length > 0).length;
  assert.equal(perGuarantee, withGuarantee + 1);
  assert.equal(report.totals.requiredItems, report.cases.length);
  assert.equal(new Set(report.cases.map(item => item.id)).size, report.cases.length);
});

test("U03-08 test layers derive from plan and E2E stays conditional", () => {
  const report = build();
  assert.deepEqual(report.layers.map(layer => [layer.testLayer, layer.required, layer.conditional]), [
    ["Static", 1, false],
    ["Unit", 2, false],
    ["Integration", 2, false],
    ["Infrastructure Safety", 1, false],
    ["E2E", 0, true],
  ]);
  // 未知の layer を推測で分類しない。
  const unknown = [...plan, scope("new-scope", "mystery-layer", "required-cases.json", "unit", [{id: "X-1", guarantees: []}])];
  assert.throws(() => build({plan: unknown}));
});

test("U03-09 every gate reason code has a failure class and investigation start", () => {
  // collector.ts の fail("...") に現れるコードが、すべて分類表にあること（Gate側の追加を検出する）。
  const collectorSource = readFileSync("verification/gate/collector.ts", "utf8");
  const used = new Set([...collectorSource.matchAll(/fail\("([A-Z_]+)"\)/g)].map(match => match[1]));
  assert.deepEqual([...used].sort(), [...collectorCodes].sort());
  for (const [code, guide] of Object.entries(gateFailureGuide)) {
    assert.ok(failureClassPriority.includes(guide.failureClass), code);
    assert.ok(guide.meaning.length > 0 && guide.investigation.length > 0, code);
  }
  // 未知のコードは分類せず Unclassified とする（存在しない分類を作らない）。
  assert.equal(guideFor("SOMETHING_NEW").failureClass, "Unclassified");
});

test("U03-10 primary failure and causal chain are stated only when observed", () => {
  const needsStatic = {"product-unit": ["static"], "http-port": ["static"], "safety": ["static"]};
  const staticFailure = {
    gateOutput: {context, pass: false, omitted: 0, issues: plan.map(item => ({code: "JOB_NOT_SUCCESS", job: item.plan.job}))},
    jobs: {...allJobs("Skipped"), static: {state: "Failure" as const}},
    observations: {static: observed("static", "Failed")},
  };
  const withDependencies = build({...staticFailure, jobDependencies: needsStatic});
  assert.equal(withDependencies.failures.primary?.code, "JOB_NOT_SUCCESS");
  assert.equal(withDependencies.failures.primary?.jobs[0], "static");
  assert.equal(withDependencies.failures.chain?.steps.length, 4);
  assert.match(withDependencies.failures.chain!.steps[1], /^3 Job が Skipped/);
  // JSONから読み直したReport（Snapshot）でも、最初の問題を「ほかの問題」に重複して出さない。
  assert.ok(!renderMarkdown(JSON.parse(JSON.stringify(withDependencies))).includes("ほかの問題"));
  // 依存関係を確認できなければ、因果を作らずに観測だけを示す。
  assert.equal(build(staticFailure).failures.chain, undefined);
  assert.equal(build({...staticFailure, jobDependencies: {"product-unit": ["static"]}}).failures.chain, undefined);
  // 上流（Job Execution）を下流（Verification Result）より先に出す。
  const mixed = build({gateOutput: {context, pass: false, omitted: 0, issues: [
    {code: "RUNNER_EXIT", job: "product-unit"},
    {code: "JOB_NOT_SUCCESS", job: "http-port"},
  ]}});
  assert.deepEqual(mixed.failures.items.map(item => item.code), ["JOB_NOT_SUCCESS", "RUNNER_EXIT"]);
});

test("U03-11 TAP observation ignores parent suite unknown names and YAML content", () => {
  const known = new Set(["A-1 one", "A-2 two", "A-3 three"]);
  const tap = [
    "TAP version 13",
    "# Subtest: owned suite",
    "    # Subtest: A-1 one",
    "    ok 1 - A-1 one",
    "      ---",
    "      duration_ms: 12.5",
    "      ...",
    "    # Subtest: A-2 two",
    "    not ok 2 - A-2 two",
    "      ---",
    "      duration_ms: 3",
    "      failureType: 'testCodeFailure'",
    "      error: |-",
    "        ok 9 - A-3 three",
    "      ...",
    "    not ok 3 - synthetic-secret unknown",
    "      ---",
    "      error: 'ok 4 - A-3 three'",
    "      ...",
    "    1..3",
    "not ok 1 - owned suite",
    "1..1",
    "# duration_ms 40",
  ].join("\n");
  const result = observeTap(tap, known, "owned suite");
  assert.deepEqual([...result.cases.keys()], ["A-1 one", "A-2 two"]);
  assert.deepEqual(result.cases.get("A-1 one"), {observation: "Passed", durationMs: 12.5});
  assert.equal(result.cases.get("A-2 two")?.observation, "Failed");
  assert.equal(result.unknownResults, 1);
  assert.equal(result.durationMs, 40);
  assert.ok(!JSON.stringify([...result.cases]).includes("synthetic-secret"));
  // skip / todo / cancel と、同名の重複（どれが正しいか分からないため観測から外す）。
  const directives = observeTap([
    "ok 1 - A-1 one # SKIP not now",
    "not ok 2 - A-2 two # TODO later",
    "not ok 3 - A-3 three", "  ---", "  failureType: 'cancelledByParent'", "  ...",
  ].join("\n"), known);
  assert.deepEqual([...directives.cases.values()].map(item => item.observation), ["Skipped", "Todo", "Cancelled"]);
  const duplicate = observeTap("ok 1 - A-1 one\nnot ok 2 - A-1 one\n", known);
  assert.equal(duplicate.cases.size, 0);
  assert.equal(duplicate.duplicateResults, 1);
});

const hostile = "</details><script>alert(1)</script> | **bold** [x](javascript:alert(1)) <img src=x onerror=alert(1)>\n# heading";

function hostileReport(): QualityReport {
  const hostilePlan = plan.map(item => ({...item, cases: item.cases.map(entry => ({...entry, testName: entry.testName + " " + hostile}))}));
  const observations = Object.fromEntries(hostilePlan.map(item => [item.plan.job, {
    artifactObserved: true, identityCurrent: true, readable: true,
    cases: new Map(item.cases.map(entry => [entry.testName, {observation: "Failed" as const}])),
  }]));
  return build({
    plan: hostilePlan,
    observations,
    gateOutput: {context, pass: false, omitted: 0, issues: [{code: "JOB_NOT_SUCCESS", job: "product-unit"}]},
    traceability: {...traceability, risks: [{id: "R-01", description: hostile, priority: "High"}]},
  });
}

test("U03-12 markdown output escapes untrusted strings", () => {
  const escaped = escapeMarkdown(hostile);
  assert.ok(!escaped.includes("<") && !escaped.includes("\n"));
  assert.ok(!/(?<!\\)\|/.test(escaped));
  assert.ok(!/(?<!\\)\[/.test(escaped));
  const markdown = renderMarkdown(hostileReport());
  assert.ok(!markdown.includes("<script"));
  assert.ok(!markdown.includes("<img"));
  assert.ok(!markdown.includes("](javascript:"));
  // <details> の開閉は Formatter 自身が出す固定タグだけ（入力で閉じさせない）。
  assert.equal(markdown.split("<details>").length, markdown.split("</details>").length);
});

test("U03-13 HTML output escapes untrusted strings and allows only the fixed script", () => {
  assert.equal(escapeHtml("<a href=\"x\" title='y'>&</a>"), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  const html = renderHtml(hostileReport());
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes("<img"));
  // すべてのタグを属性ごとに読み、Formatterが使うタグ以外・イベントハンドラ属性がないことを確認する。
  // （エスケープされた本文や属性値の中の "onerror=" はタグではない）
  const allowedTags = new Set(["html", "head", "meta", "title", "style", "body", "a", "header", "h1", "h2", "h3", "p", "nav", "ul", "li",
    "main", "section", "span", "div", "dl", "dt", "dd", "code", "article", "ol", "table", "caption", "thead", "tbody", "tr", "th", "td",
    "abbr", "details", "summary", "label", "input", "select", "option", "output", "i", "strong", "br", "footer", "script"]);
  const withoutScript = html.replace("<script>" + dashboardScript + "</script>", "");
  const tagPattern = /<\/?([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>|<!doctype html>/g;
  let consumed = 0;
  for (const match of withoutScript.matchAll(tagPattern)) {
    if (match[1]) {
      assert.ok(allowedTags.has(match[1]), "unexpected tag " + match[1]);
      for (const attribute of (match[2] ?? "").matchAll(/\s+([a-z-]+)(?:="[^"<>]*")?/g)) assert.ok(!attribute[1].startsWith("on"), attribute[1]);
    }
    consumed += 1;
  }
  // "<" は上のタグとしてだけ現れる（本文中の "<" はすべてエスケープ済み）。
  assert.equal(withoutScript.split("<").length - 1, consumed);
  // リンク先はページ内アンカーか GitHub の https URL だけ（本文として表示される "javascript:" はリンクではない）。
  for (const href of html.matchAll(/href="([^"]*)"/g)) assert.match(href[1], /^(#[a-z-]+|https:\/\/github\.com\/)/);
  // 実行可能なスクリプトは固定の1つだけで、CSPのハッシュで許可されている。
  assert.equal(html.split("<script").length - 1, 1);
  assert.match(html, /script-src 'sha256-[A-Za-z0-9+/=]+'/);
  assert.ok(html.includes("<script>" + dashboardScript + "</script>"));
});

test("U03-14 traceability is read from design documents and rejects malformed tables", () => {
  const documents = {
    mapping: "| Guarantee ID | Risk | Contract | Primary layer / boundary | Evidence |\n| --- | --- | --- | --- | --- |\n"
      + "| S-01 | R-02 | C-03 | Static: typecheck | exit |\n| E-01 | R-09 | C-09 | Browser E2E: UI only | trace |\n\n"
      + "| Risk | Contract → Guarantee ID |\n| --- | --- |\n| R-02 | C-03→S-01 |\n| R-09 | C-09→E-01 (Conditional) |\n",
    risks: "| Risk | Failure Class / impact | Contract | Priority |\n| --- | --- | --- | --- |\n| R-02 | role | C-03 | High |\n| R-09 | UI | C-09 | Medium |\n",
    productContract: "| ID | 条件 | 結果 |\n| --- | --- | --- |\n| C-03 | viewer GET | 200 |\n| C-09 | UI | no false success |\n",
    testStrategy: "| ID | Contract |\n| --- | --- |\n| G-01 | decide |\n",
  };
  const parsed = parseTraceability(documents);
  assert.deepEqual(parsed.guarantees, [
    {id: "S-01", risks: ["R-02"], contracts: ["C-03"], primaryLayer: "Static", conditional: false},
    {id: "E-01", risks: ["R-09"], contracts: ["C-09"], primaryLayer: "Browser E2E", conditional: true},
  ]);
  // 表の形式違い・資料にないRisk/Contractの参照は、推測せずに例外にする。
  assert.throws(() => parseTraceability({...documents, mapping: documents.mapping.replace("| S-01 | R-02 |", "| S-01 | R-99 |")}));
  assert.throws(() => parseTraceability({...documents, mapping: documents.mapping.replace("| S-01 |", "| broken |")}));
  assert.throws(() => parseTraceability({...documents, risks: "no table"}));
});

test("U03-15 history compares case outcomes only within the same commit and runtime", () => {
  const failing = observed("product-unit");
  failing.cases.set("U01-02 synthetic", {observation: "Failed"});
  const failed = (commit: string, runId: string) => build({
    execution: {...execution, commit, runId, attempt: "1"},
    gateOutput: {context: {commit, runId, attempt: "1"}, pass: false, omitted: 0, issues: [{code: "JOB_NOT_SUCCESS", job: "product-unit"}]},
    observations: {...allObserved(), "product-unit": failing},
  });
  const passed = (commit: string, runId: string) => build({
    execution: {...execution, commit, runId, attempt: "1"},
    gateOutput: {context: {commit, runId, attempt: "1"}, pass: true, issues: [], omitted: 0},
  });
  // 異なるCommitで成功と失敗が分かれても、Flakyの根拠にしない。
  const different = analyzeHistory([passed("b".repeat(40), "1"), failed("c".repeat(40), "2")]);
  assert.equal(different.caseVariation.analyzable, false);
  assert.equal(different.caseVariation.candidates.length, 0);
  assert.deepEqual(different.decisions, {PASS: 1, FAIL: 1, UNAVAILABLE: 0});
  assert.deepEqual(different.failureClassCounts, {"Job Execution": 1});
  // 同じCommit・同じRuntimeで結果が分かれた場合だけ候補にする。
  const same = analyzeHistory([passed("d".repeat(40), "3"), failed("d".repeat(40), "4")]);
  assert.equal(same.caseVariation.analyzable, true);
  assert.deepEqual(same.caseVariation.candidates.map(item => [item.caseId, item.outcomes]), [["U01-02", ["Failed", "Passed"]]]);
});

test("U03-16 job execution state comes only from needs results", () => {
  const jobs = jobsFromNeeds(JSON.stringify({
    "static": {result: "success"},
    "product-unit": {result: "failure"},
    "http-port": {result: "cancelled"},
    "safety": {result: "skipped"},
    "extra": {result: "success"},
  }), ["static", "product-unit", "http-port", "safety", "missing"]);
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([job, record]) => [job, record.state])), {
    "static": "Success", "product-unit": "Failure", "http-port": "Cancelled", "safety": "Skipped", "missing": "Unknown",
  });
  assert.ok(Object.values(jobsFromNeeds("not json", ["static"])).every(record => record.state === "Unknown"));
  // Jobが成功していても、Gateが拒否したScopeのEvidenceは Valid にならない（状態は独立）。
  const report = build({gateOutput: {context, pass: false, omitted: 0, issues: [{code: "IDENTITY_MISMATCH", job: "static"}]}});
  assert.equal(scopeOf(report, "static").jobState, "Success");
  assert.equal(scopeOf(report, "static").evidence, "Invalid");
  assert.equal(readGateRecord(pass, execution, new Set(["static"])).decision, "PASS");
});
