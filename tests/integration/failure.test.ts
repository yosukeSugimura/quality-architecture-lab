import assert from "node:assert/strict";
import { test } from "node:test";
import { httpPort, resourcePath } from "../support/http-port.ts";

// I-05（Port側）: Repositoryの結果を注入して、HTTP応答への対応付けを検証する。
// COMMIT結果不明（unknown）は実DBで安定して再現できないため、Portで注入する（実DBでの結果確定は対象外）。
// 実DBのTransaction失敗と0件更新は database-failure.test.ts（M2c）が担当する。

test("I05-02 unknown commit outcome no retry", async t => {
  const h = await httpPort(t,{auth:{kind:"authenticated",userId:"editor"},role:"editor",update:{kind:"unknown"}});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"  Changed  "}'),{status:500,body:{code:"UPDATE_OUTCOME_UNKNOWN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Changed"]]);
});

test("I05-03-http missing update outcome maps to 404", async t => {
  const h = await httpPort(t,{auth:{kind:"authenticated",userId:"editor"},role:"editor",update:{kind:"missing"}});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:404,body:{code:"NOT_FOUND"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Changed"]]);
});

test("I05-04-membership membership failure stops processing", async t => {
  const h = await httpPort(t,{failure:"membership"});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:500,body:{code:"INTERNAL_ERROR"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"]]);
});

test("I05-04-read read failure stops processing", async t => {
  const h = await httpPort(t,{auth:{kind:"authenticated",userId:"editor"},role:"editor",failure:"read"});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:500,body:{code:"INTERNAL_ERROR"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
});
