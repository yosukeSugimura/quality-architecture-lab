import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../../verification/gate/decision.ts";

// U-02 → G-01: Pure Decision の判定の意味を、小さな合成集合で1つの失敗分類につき1件ずつ固定する。
// 組み合わせの全列挙はしない。Reportの解析やCI連携は I-06（tests/integration/gate.test.ts）の範囲。

const ok = (id:string) => ({id,status:"pass"});
function reject(expected:unknown,actual:unknown,reasons:unknown) {
  assert.deepEqual(decide(expected,actual),{pass:false,reasons});
}

test("U02-01 exact successful set passes regardless of order", () => {
  const expected = Object.freeze(["A","B"]); const actual = Object.freeze([Object.freeze({id:"B",status:"pass"}),Object.freeze({id:"A",status:"pass"})]); assert.deepEqual(decide(expected,actual),{pass:true,reasons:[]});
});

test("U02-02 missing required result fails", () => {
  reject(["A","B"],[ok("A")],[{code:"MISSING_RESULT",id:"B"}]);
});

test("U02-02-empty empty observations fail", () => {
  reject(["A"],[],[{code:"MISSING_RESULT",id:"A"}]);
});

test("U02-03 duplicate result fails even when both pass", () => {
  reject(["A"],[ok("A"),ok("A")],[{code:"DUPLICATE_RESULT",id:"A"}]);
});

test("U02-04 unexpected result fails without echoing unknown ID", () => {
  reject(["A"],[ok("A"),ok("synthetic-secret")],[{code:"UNEXPECTED_RESULT"}]);
});

test("U02-04-replacement equal counts do not hide missing and unexpected", () => {
  reject(["A","B"],[ok("A"),ok("C")],[{code:"MISSING_RESULT",id:"B"},{code:"UNEXPECTED_RESULT"}]);
});

test("U02-05-fail failed result fails", () => {
  reject(["A"],[{id:"A",status:"fail"}],[{code:"FAILED_RESULT",id:"A"}]);
});

test("U02-05-skip skipped result fails", () => {
  reject(["A"],[{id:"A",status:"skip"}],[{code:"SKIPPED_RESULT",id:"A"}]);
});

test("U02-05-cancelled cancelled result fails", () => {
  reject(["A"],[{id:"A",status:"cancelled"}],[{code:"CANCELLED_RESULT",id:"A"}]);
});

test("U02-05-invalid invalid status fails", () => {
  reject(["A"],[{id:"A",status:"invalid"}],[{code:"INVALID_STATUS",id:"A"}]);
});

test("U02-06-status unknown status fails without echoing value", () => {
  reject(["A"],[ok("A"),{id:"A",status:"synthetic-secret"}],[{code:"INVALID_RESULT"}]);
});

test("U02-06-shape malformed record fails despite complete valid set", () => {
  for (const bad of [null,[],{}, {id:"A"}, {id:1,status:"pass"}, {id:"",status:"pass"}, {id:"A",status:"pass",extra:true}, Object.create({id:"A",status:"pass"})]) reject(["A"],[ok("A"),bad],[{code:"INVALID_RESULT"}]);
});

test("U02-06-accessor accessor record rejected without invocation", () => {
  const bad = {get id(){throw Error("must not read");},status:"pass"}; reject(["A"],[ok("A"),bad],[{code:"INVALID_RESULT"}]);
});

test("U02-06-container nonarray observations fail", () => {
  for(const bad of [null,undefined,{}, "pass"]) reject(["A"],bad,[{code:"INVALID_RESULTS"}]);
});

test("U02-07-empty empty expected set fails", () => {
  reject([],[],[{code:"INVALID_EXPECTED_SET"}]);
});

test("U02-07-duplicate duplicate expected ID fails", () => {
  reject(["A","A"],[ok("A")],[{code:"DUPLICATE_EXPECTED_ID"}]);
});

test("U02-07-invalid malformed expected set fails", () => {
  for(const bad of [null,{},[""],["A\n"],[1],Array(1)]) reject(bad,[ok("A")],[{code:"INVALID_EXPECTED_SET"}]);
});

test("U02-08 multiple reasons deterministic without input mutation", () => {
  const expected = Object.freeze(["B","A"]); const actual = Object.freeze([Object.freeze({id:"A",status:"fail"}),Object.freeze(ok("A")),Object.freeze(ok("C"))]); const reasons = [{code:"DUPLICATE_RESULT",id:"A"},{code:"FAILED_RESULT",id:"A"},{code:"MISSING_RESULT",id:"B"},{code:"UNEXPECTED_RESULT"}]; reject(expected,actual,reasons); assert.deepEqual(decide(expected,actual),decide([...expected].reverse(),[...actual].reverse()));
});
