// 診断用のTAP観測（Diagnostic Observation）。
//
// Quality Gate の collector.ts は、Jobが成功しなかったScopeのTAPを読まずに失敗とする（短絡評価）。
// それは判定として正しいが、人間が調査するときには「どのCaseが落ちたか」が必要になる。
// このファイルは、その情報を判定とは別の経路で取り出す。
//
// ここで得た結果は「参考となる観測」であり、検証済みEvidenceではない。
// - 合否判定には一切使わない（Gateの判定経路とは独立）。
// - 文法の厳密な検証はしない（それは collector.ts の責務）。読めた範囲だけを返す。
// - 表示に使うのは、Manifestに載っている既知のTest名と、固定の状態だけ。
//   Raw出力（失敗メッセージ・YAML診断の中身・未知のTest名）は返さない。
import type {CaseObservation} from "./model.ts";

export type TapCaseObservation = {observation: CaseObservation; durationMs?: number};

export type TapObservation = {
  // Manifestの testName → 観測結果。観測されなかったCaseは含まない。
  cases: Map<string, TapCaseObservation>;
  // 既知のTest名に一致しなかった結果行の件数（名前は保持しない）。
  unknownResults: number;
  // 同じ既知のTest名が2回以上現れた件数。該当Caseの観測は信頼できないため「Not Observed」にする。
  duplicateResults: number;
  // ルートの集計行 "# duration_ms N"（Test Runnerの実行時間）。
  durationMs?: number;
  // 実DB Scopeの "PostgreSQL server_version_num=NNNNNN"。形式が一致した場合だけ。
  postgresServerVersion?: string;
};

// TAPの1行が長すぎる・行数が多すぎる場合は、それ以上読まない（入力サイズを有界に扱う）。
const MAX_LINES = 50_000;
const MAX_LINE_LENGTH = 4_096;

// Node TAP はTest名の "#" と "\" をエスケープする。比較の前に元に戻す。
function unescapeName(name: string): string {
  return name.replace(/\\([\\#])/g, "$1");
}

// "ok 3 - name # SKIP reason" の directive を分離する。エスケープされた "\#" は名前の一部。
function splitDirective(text: string): {name: string; directive?: "SKIP" | "TODO"} {
  const match = /^(.*?)(?<!\\) # (SKIP|TODO)\b/i.exec(text);
  if (!match) return {name: text};
  return {name: match[1], directive: match[2].toUpperCase() as "SKIP" | "TODO"};
}

export function observeTap(
  reportText: string,
  knownTestNames: ReadonlySet<string>,
  parentSuite?: string,
): TapObservation {
  const result: TapObservation = {cases: new Map(), unknownResults: 0, duplicateResults: 0};
  const duplicated = new Set<string>();
  const lines = reportText.replace(/\r\n/g, "\n").split("\n").slice(0, MAX_LINES);

  // 直前の結果行（YAMLブロックの duration_ms / failureType を結び付けるため）。
  let lastCase: TapCaseObservation | undefined;
  let lastIndent = "";
  let inYaml = false;
  // 直前の行が結果行か。YAMLブロックは結果行の直後にだけ始まる。
  // 未知のTest名・親Suiteの結果行の後でもYAMLとして読み飛ばす（失敗メッセージ内の "ok 1 - ..." を結果と誤読しない）。
  let afterResult = false;

  for (const rawLine of lines) {
    const line = rawLine.length > MAX_LINE_LENGTH ? rawLine.slice(0, MAX_LINE_LENGTH) : rawLine;

    if (inYaml) {
      if (line.trim() === "...") {
        inYaml = false;
        continue;
      }
      if (!lastCase) continue;
      // YAMLの中で読むのは、数値の duration_ms と、固定値の failureType だけ。
      const yamlIndent = lastIndent + "  ";
      const duration = new RegExp("^" + yamlIndent + "duration_ms: ([0-9]+(?:\\.[0-9]+)?)$").exec(line);
      if (duration) lastCase.durationMs = Number(duration[1]);
      if (line === yamlIndent + "failureType: 'cancelledByParent'" && lastCase.observation === "Failed") {
        lastCase.observation = "Cancelled";
      }
      continue;
    }

    if (/^ *---$/.test(line) && afterResult) {
      inYaml = true;
      afterResult = false;
      continue;
    }
    afterResult = false;

    const resultLine = /^( *)(not ok|ok) [0-9]+ - (.*)$/.exec(line);
    if (resultLine) {
      const [, indent, status, text] = resultLine;
      const {name: escapedName, directive} = splitDirective(text);
      const name = unescapeName(escapedName);
      lastCase = undefined;
      lastIndent = indent;
      afterResult = true;
      // 親Suite（実DB Scopeの入れ物）は必須Caseではないため数えない。
      if (parentSuite !== undefined && name === parentSuite && indent === "") continue;
      if (!knownTestNames.has(name)) {
        result.unknownResults += 1;
        continue;
      }
      if (result.cases.has(name)) {
        result.duplicateResults += 1;
        duplicated.add(name);
        continue;
      }
      let observation: CaseObservation;
      if (directive === "TODO") observation = "Todo";
      else if (directive === "SKIP") observation = "Skipped";
      else observation = status === "ok" ? "Passed" : "Failed";
      lastCase = {observation};
      result.cases.set(name, lastCase);
      continue;
    }

    const totalDuration = /^# duration_ms ([0-9]+(?:\.[0-9]+)?)$/.exec(line);
    if (totalDuration) {
      result.durationMs = Number(totalDuration[1]);
      continue;
    }
    const postgres = /^(?: {4})?# PostgreSQL server_version_num=([0-9]{6})$/.exec(line);
    if (postgres) result.postgresServerVersion = postgres[1];
  }

  // 同じ名前が複数回現れたCaseは、どの結果が正しいか分からないため観測から外す。
  for (const name of duplicated) result.cases.delete(name);
  return result;
}

// Static check（typecheck）の終了コードを観測する。"0" 以外の整数は失敗として観測する。
export function observeStaticExit(exitText: string): CaseObservation {
  const value = exitText.trim();
  if (value === "0") return "Passed";
  if (/^[1-9][0-9]{0,2}$/.test(value)) return "Failed";
  return "Not Observed";
}
