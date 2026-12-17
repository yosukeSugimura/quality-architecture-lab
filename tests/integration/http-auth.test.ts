import assert from "node:assert/strict";
import { test } from "node:test";
import { httpPort, resourcePath } from "../support/http-port.ts";

// I-01（と I03-04）: 実際のHTTPリクエストを loopback で送り、認証Portと Repository の呼び出しを観測する。
// 検証したいのは「未認証・認証基盤の利用不能・主体の偽装で、DBへ到達しない／更新しない」こと。
// そのため実DBではなく Port Injection で十分であり、呼び出し列そのものを期待値にする。

test("I01-01-plain unauthenticated GET", async t => {
  const h = await httpPort(t,{auth:{kind:"unauthenticated"}});
  assert.deepEqual(await h.request(),{status:401,body:{code:"UNAUTHENTICATED"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-01-header unauthenticated header spoof", async t => {
  const h = await httpPort(t,{auth:{kind:"unauthenticated"}});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}',{"x-user-id":"editor","x-role":"editor"}),{status:401,body:{code:"UNAUTHENTICATED"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-01-query unauthenticated query spoof", async t => {
  const h = await httpPort(t,{auth:{kind:"unauthenticated"}});
  assert.deepEqual(await h.request(resourcePath+"?userId=editor&role=editor","PATCH",'{"name":"Changed"}'),{status:401,body:{code:"UNAUTHENTICATED"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-01-body unauthenticated body spoof", async t => {
  const h = await httpPort(t,{auth:{kind:"unauthenticated"}});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed","userId":"editor","role":"editor"}'),{status:401,body:{code:"UNAUTHENTICATED"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-02-unavailable auth unavailable", async t => {
  const h = await httpPort(t,{auth:{kind:"unavailable"}});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:500,body:{code:"INTERNAL_ERROR"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-02-throw auth throws without leaking detail", async t => {
  const h = await httpPort(t,{authThrows:true});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:500,body:{code:"INTERNAL_ERROR"}});
  assert.deepEqual(h.calls,[["auth"]]);
});

test("I01-03 viewer header spoof denied", async t => {
  const h = await httpPort(t);
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}',{"x-user-id":"editor","x-role":"editor"}),{status:403,body:{code:"FORBIDDEN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
});

test("I01-04 viewer query spoof denied", async t => {
  const h = await httpPort(t);
  assert.deepEqual(await h.request(resourcePath+"?userId=editor&role=editor","PATCH",'{"name":"Changed"}'),{status:403,body:{code:"FORBIDDEN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
});

test("I01-05 viewer body spoof denied before semantic validation", async t => {
  const h = await httpPort(t);
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed","userId":"editor","role":"editor"}'),{status:403,body:{code:"FORBIDDEN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
});

test("I03-04-read unknown role read denied", async t => {
  const h = await httpPort(t,{role:"admin"});
  assert.deepEqual(await h.request(),{status:403,body:{code:"FORBIDDEN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
});

test("I03-04-update unknown role update denied", async t => {
  const h = await httpPort(t,{role:"admin"});
  assert.deepEqual(await h.request(resourcePath,"PATCH",'{"name":"Changed"}'),{status:403,body:{code:"FORBIDDEN"}});
  assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
});
