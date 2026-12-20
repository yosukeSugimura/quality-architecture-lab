// Traceability: Risk → Contract → Guarantee の対応を、既存の設計資料（Markdownの表）から読み取る。
//
// 正本は docs/ の設計資料。Reporting用に別の対応表を持つと二重管理になり、資料と表示が食い違う。
// そのため、ここでは表を「読むだけ」にして、RiskやContractの意味を独自に解釈・再定義しない。
// 表の形式が想定と違えば例外にする（誤った対応を表示するより、表示しないほうが安全）。
//
// 読む資料:
// - docs/guarantee-mapping.md : Guarantee ID ↔ Risk / Contract / Primary layer（主表）と、Conditional の印
// - docs/risk-analysis.md     : Risk ID と内容・優先度
// - docs/product-contract.md  : Product Contract（C-xx）の条件
// - docs/test-strategy.md     : 検証基盤のContract（G-xx）

import type {TraceContract, TraceRisk} from "./model.ts";

export const traceDocuments = {
  mapping: "docs/guarantee-mapping.md",
  risks: "docs/risk-analysis.md",
  productContract: "docs/product-contract.md",
  testStrategy: "docs/test-strategy.md",
} as const;

export type TraceGuarantee = {
  id: string;
  risks: string[];
  contracts: string[];
  primaryLayer: string;
  conditional: boolean;
};

export type Traceability = {
  guarantees: TraceGuarantee[];
  risks: TraceRisk[];
  contracts: TraceContract[];
};

// Markdownの表の行を、セルの配列にする。表の行でなければ undefined。
function tableCells(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return undefined;
  return trimmed.slice(1, -1).split("|").map(cell => cell.trim());
}

// 指定した見出し行（1列目の文字列）で始まる表の、データ行だけを返す。
function tableRows(markdown: string, firstHeader: string): string[][] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex(line => tableCells(line)?.[0] === firstHeader);
  if (start < 0) throw Error("table not found: " + firstHeader);
  const rows: string[][] = [];
  // 見出し行の次は区切り行（| --- |）。その次からデータ行。
  for (const line of lines.slice(start + 2)) {
    const cells = tableCells(line);
    if (!cells) break;
    rows.push(cells);
  }
  if (rows.length === 0) throw Error("empty table: " + firstHeader);
  return rows;
}

const idList = (cell: string, pattern: RegExp): string[] => {
  const ids = cell.split(",").map(value => value.trim());
  if (ids.length === 0 || ids.some(id => !pattern.test(id))) throw Error("invalid id list: " + cell);
  return ids;
};

const guaranteeIdPattern = /^[A-Z]-\d{2}$/;
const riskIdPattern = /^R-\d{2}$/;
const contractIdPattern = /^[CG]-\d{2}$/;

export function parseTraceability(documents: {
  mapping: string;
  risks: string;
  productContract: string;
  testStrategy: string;
}): Traceability {
  // Risk × Contract 表で "(Conditional)" と書かれたGuaranteeを条件付きとして扱う。
  const conditional = new Set<string>();
  for (const [, pairs] of tableRows(documents.mapping, "Risk")) {
    for (const match of pairs.matchAll(/([A-Z]-\d{2}) \(Conditional\)/g)) conditional.add(match[1]);
  }

  const guarantees = tableRows(documents.mapping, "Guarantee ID").map(cells => {
    if (cells.length !== 5 || !guaranteeIdPattern.test(cells[0])) throw Error("invalid mapping row");
    const [id, risks, contracts, layer] = cells;
    // "Static: role/actionの型..." のように、":" の前が主な層の名前。
    const primaryLayer = layer.split(":")[0].trim();
    if (!primaryLayer) throw Error("invalid layer");
    return {
      id,
      risks: idList(risks, riskIdPattern),
      contracts: idList(contracts, contractIdPattern),
      primaryLayer,
      conditional: conditional.has(id),
    };
  });
  if (new Set(guarantees.map(item => item.id)).size !== guarantees.length) throw Error("duplicate guarantee");

  const risks = tableRows(documents.risks, "Risk").map(cells => {
    if (cells.length !== 4 || !riskIdPattern.test(cells[0])) throw Error("invalid risk row");
    return {id: cells[0], description: cells[1], priority: cells[3]};
  });

  const productContracts = tableRows(documents.productContract, "ID").map(cells => {
    if (cells.length !== 3 || !/^C-\d{2}$/.test(cells[0])) throw Error("invalid contract row");
    return {id: cells[0], summary: cells[1] + " → " + cells[2]};
  });
  const verificationContracts = tableRows(documents.testStrategy, "ID").map(cells => {
    if (cells.length !== 2 || !/^G-\d{2}$/.test(cells[0])) throw Error("invalid verification contract row");
    return {id: cells[0], summary: cells[1]};
  });

  // 主表が参照するRisk / Contractが、それぞれの資料に定義されていること。
  const riskIds = new Set(risks.map(risk => risk.id));
  const contractIds = new Set([...productContracts, ...verificationContracts].map(contract => contract.id));
  for (const guarantee of guarantees) {
    if (guarantee.risks.some(id => !riskIds.has(id))) throw Error("unknown risk in mapping");
    if (guarantee.contracts.some(id => !contractIds.has(id))) throw Error("unknown contract in mapping");
  }

  return {guarantees, risks, contracts: [...productContracts, ...verificationContracts]};
}
