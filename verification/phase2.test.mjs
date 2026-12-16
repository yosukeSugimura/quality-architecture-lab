import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { startDatabase, validateBinding, validateIdentity } from "../src/infrastructure/lab-db.ts";
import { repository } from "../src/infrastructure/postgres.ts";
import { server } from "../src/infrastructure/http.ts";

const containers = () => execFileSync("docker", [
  "--host", "unix:///var/run/docker.sock", "ps", "-aq", "--filter", "label=quality.lab.owner"
], { encoding: "utf8", timeout: 15000, env: {PATH: process.env.PATH, HOME: process.env.HOME} })
  .trim().split(/\s+/).filter(Boolean).sort();
const auth = req => {
  // Synthetic port results only; do not use the demo token-printing entrypoint.
  const userId = ({ "Bearer fixture-viewer": "viewer", "Bearer fixture-editor": "editor",
    "Bearer fixture-other": "other" })[req.headers.authorization];
  return userId ? {kind:"authenticated", userId} : {kind:"unauthenticated"};
};

test("connection binding and identity validators fail closed", () => {
  assert.equal(validateBinding("127.0.0.1:12345"), 12345);
  for (const binding of ["0.0.0.0:5432", "127.0.0.1:0", "127.0.0.1:65536",
    "remote:5432", "127.0.0.1:5432\n0.0.0.0:5432"]) {
    assert.throws(() => validateBinding(binding));
  }
  const row = {db:"quality_lab", role:"lab_app", owner:"run",
    super:false, createdb:false, createrole:false, replication:false, bypass:false};
  assert.doesNotThrow(() => validateIdentity([row], "run"));
  for (const bad of [{owner:"other"}, {db:"shared"}, {role:"postgres"}, {super:true},
    {createdb:true}, {createrole:true}, {replication:true}, {bypass:true}]) {
    assert.throws(() => validateIdentity([{...row,...bad}], "run"));
  }
  assert.throws(() => validateIdentity([], "run"));
});

test("real database startup, HTTP boundaries, isolation and normal cleanup", async () => {
  const before = containers();
  const db = await startDatabase();
  const app = server(repository(db.pool), auth);
  try {
    const version = await db.pool.query("SHOW server_version_num");
    assert.equal(version.rows[0].server_version_num, "160016");
    console.log("PostgreSQL server_version_num=160016");
    app.listen(0, "127.0.0.1");
    await once(app,"listening");
    const url = "http://127.0.0.1:" + app.address().port;
    const request = async (path, method, token, body, extra = {}) => {
      const headers = {...extra};
      if (token) headers.authorization = "Bearer fixture-" + token;
      if (body !== undefined) headers["content-type"] = "application/json";
      const response = await fetch(url + path, {method,headers,body});
      return [response.status, await response.json()];
    };
    const rows = async () => (await db.pool.query(
      "SELECT tenant_id,resource_id,name FROM lab.resources ORDER BY tenant_id,resource_id"
    )).rows;
    const a = "/tenants/a/resources/same";
    const b = "/tenants/b/resources/same";
    const initial = await rows();
    assert.deepEqual(await request(a,"GET"), [401,{code:"UNAUTHENTICATED"}]);
    assert.deepEqual(await request(a,"GET","viewer"), [200,{id:"same",name:"Alpha"}]);
    assert.deepEqual(await request(b,"GET","other"), [200,{id:"same",name:"Beta"}]);
    assert.deepEqual(await request(b,"GET","viewer"), [404,{code:"NOT_FOUND"}]);
    assert.deepEqual(await request("/tenants/a/resources/only-b","GET","viewer"), [404,{code:"NOT_FOUND"}]);
    assert.deepEqual(await request(a,"PATCH","viewer",'{"name":"bad"}',{"x-role":"editor","x-user-id":"editor"}), [403,{code:"FORBIDDEN"}]);
    assert.deepEqual(await request(b,"PATCH","editor",'{"name":"bad"}'), [404,{code:"NOT_FOUND"}]);
    assert.deepEqual(await request(a,"PATCH","editor",'{"name":'), [400,{code:"INVALID_INPUT"}]);
    assert.deepEqual(await request(a,"PATCH","editor",'{"name":" "}'), [400,{code:"INVALID_INPUT"}]);
    assert.deepEqual(await rows(),initial);
    assert.deepEqual(await request(a,"PATCH","editor",'{"name":"  Updated  "}'), [200,{id:"same",name:"Updated"}]);
    assert.deepEqual(await rows(), initial.map(row => row.tenant_id === "a" && row.resource_id === "same" ? {...row,name:"Updated"} : row));
    // Force a definite UPDATE failure using a constraint on the owned database.
    await db.pool.query("ALTER TABLE lab.resources ADD CONSTRAINT phase2_reject CHECK (name <> 'Rejected')");
    const updated = await rows();
    assert.deepEqual(await request(a,"PATCH","editor",'{"name":"Rejected"}'), [500,{code:"INTERNAL_ERROR"}]);
    assert.deepEqual(await rows(),updated);
  } finally {
    try {
      if (app.listening) {
        const closed = new Promise((resolve,reject)=>app.close(error=>error?reject(error):resolve()));
        app.closeAllConnections();
        await closed;
      }
    } finally {
      await db.cleanup();
      assert.deepEqual(containers(),before);
    }
  }
});

test("cleanup after controlled failure in an owned DB scope", async () => {
  const before = containers();
  const marker = new Error("controlled failure");
  await assert.rejects(async()=>{
    const db = await startDatabase();
    try { throw marker; } finally { await db.cleanup(); }
  }, error => error === marker);
  assert.deepEqual(containers(), before);
});
