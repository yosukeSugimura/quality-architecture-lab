import assert from "node:assert/strict";
import { test } from "node:test";
import { realDbSuite, changedOnly } from "../support/real-db.ts";

// I-02 / I-03 / I-04: HTTP + 実DB。tenant条件の漏れや副作用はMockでは検出できないため、
// 所有する使い捨てPostgreSQLに対して実際のSQLを実行する。
// 各Caseは Fixture を reset してから実行し、Repositoryと独立したSQL（snapshot）で全行の before / after を比較する。
// Await each child: no parallel mutation of the owned fixture. Child hooks close HTTP before reset.
test("M2b owned real database suite", async t => {
  const lab = await realDbSuite(t);
  await t.test("I02-01-viewer-a viewer A reads Alpha", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"viewer");
    assert.deepEqual(await h.request("/tenants/a/resources/same"),{status:200,body:{id:"same",name:"Alpha"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-01-editor-a editor A reads Alpha", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same"),{status:200,body:{id:"same",name:"Alpha"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-02-editor-b editor B reads Beta", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"other");
    assert.deepEqual(await h.request("/tenants/b/resources/same"),{status:200,body:{id:"same",name:"Beta"}});
    assert.deepEqual(h.calls,[["auth"],["membership","b","other"],["read","b","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-03 nonmember GET returns identical 404", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"viewer");
    assert.deepEqual(await h.request("/tenants/b/resources/same","GET"),{status:404,body:{code:"NOT_FOUND"}});
    assert.deepEqual(h.calls,[["auth"],["membership","b","viewer"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-04 nonmember PATCH returns identical 404", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"viewer");
    assert.deepEqual(await h.request("/tenants/b/resources/same","PATCH", '{"name":"Changed"}'),{status:404,body:{code:"NOT_FOUND"}});
    assert.deepEqual(h.calls,[["auth"],["membership","b","viewer"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-05 other-tenant-only GET returns identical 404", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/only-b","GET"),{status:404,body:{code:"NOT_FOUND"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","only-b"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I02-06 other-tenant-only PATCH returns identical 404", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/only-b","PATCH", '{"name":"Changed"}'),{status:404,body:{code:"NOT_FOUND"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","only-b"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I03-01 editor normalized update only target row", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"  Updated  \"}"),{status:200,body:{id:"same",name:"Updated"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Updated"]]);
    assert.deepEqual(await lab.snapshot(),changedOnly(before,"a","same","Updated"));
  });

  await t.test("I03-02-viewer viewer role denies update in a", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"viewer");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH",'{"name":"Changed"}'),{status:403,body:{code:"FORBIDDEN"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","viewer"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I03-02-cross-role viewer role denies update in b", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/b/resources/same","PATCH",'{"name":"Changed"}'),{status:403,body:{code:"FORBIDDEN"}});
    assert.deepEqual(h.calls,[["auth"],["membership","b","editor"],["read","b","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I03-03 database rejects unknown role", async c => {
    const before = await lab.reset();
    await assert.rejects(lab.db.pool.query("INSERT INTO lab.memberships(tenant_id,user_id,role) VALUES ($1,$2,$3)",["a","invalid-role","admin"]),{code:"23514"});
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-empty invalid tenant empty", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants//resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-empty invalid resource empty", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-long invalid tenant long", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-long invalid resource long", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-unicode invalid tenant unicode", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/%E3%81%82/resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-unicode invalid resource unicode", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/%E3%81%82"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-slash invalid tenant slash", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/%2F/resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-slash invalid resource slash", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/%2F"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-newline invalid tenant newline", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/%0A/resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-newline invalid resource newline", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/%0A"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-tenant-escape invalid tenant escape", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/%ZZ/resources/same"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-01-resource-escape invalid resource escape", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/%ZZ"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-02-short one-character tenant and resource", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/x"),{status:200,body:{id:"x",name:"Short"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","x"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-02-long-resource 64-character resource", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"),{status:200,body:{id:"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",name:"Long resource"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-02-long-tenant 64-character tenant", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/resources/x"),{status:200,body:{id:"x",name:"Long tenant"}});
    assert.deepEqual(h.calls,[["auth"],["membership","xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","editor"],["read","xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","x"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-02-case case-sensitive resource", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/Same"),{status:200,body:{id:"Same",name:"Capital"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","Same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-03-null invalid body null", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","null"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-03-array invalid body array", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","[]"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-03-missing invalid body missing", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-03-type invalid body type", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":1}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-03-unknown invalid body unknown", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"Good\",\"extra\":true}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-04-empty trimmed empty name", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"  \\t \"}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-04-long 101 codepoint name", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀\"}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-04-one one codepoint name", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\" 😀 \"}"),{status:200,body:{id:"same",name:"😀"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","😀"]]);
    assert.deepEqual(await lab.snapshot(),changedOnly(before,"a","same","😀"));
  });

  await t.test("I04-04-hundred 100 codepoint name", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\" 😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀 \"}"),{status:200,body:{id:"same",name:"😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀"]]);
    assert.deepEqual(await lab.snapshot(),changedOnly(before,"a","same","😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀"));
  });

  await t.test("I04-05-nul NUL rejected", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"a\\u0000b\"}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-05-surrogate isolated surrogate rejected", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"\\uD800\"}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-06 malformed JSON before auth", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-07 non JSON content type before auth", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"Changed\"}","text/plain"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[]);
    assert.deepEqual(await lab.snapshot(),before);
  });

  await t.test("I04-08-valid duplicate key last valid", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":null,\"name\":\"  Last  \"}"),{status:200,body:{id:"same",name:"Last"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Last"]]);
    assert.deepEqual(await lab.snapshot(),changedOnly(before,"a","same","Last"));
  });

  await t.test("I04-08-invalid duplicate key last invalid", async c => {
    const before = await lab.reset();
    const h = await lab.http(c,"editor");
    assert.deepEqual(await h.request("/tenants/a/resources/same","PATCH","{\"name\":\"First\",\"name\":null}"),{status:400,body:{code:"INVALID_INPUT"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"]]);
    assert.deepEqual(await lab.snapshot(),before);
  });
});
