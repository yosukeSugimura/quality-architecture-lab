import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { localListener } from "../src/infrastructure/listener.ts";
import { startDatabase, validateBinding, validateIdentity } from "../src/infrastructure/lab-db.ts";
import { verifiedDatabase, rejectAmbientDatabaseConfig, ownedContainer, removeOwnedContainer } from "../src/infrastructure/verified-db.ts";
import { repository } from "../src/infrastructure/postgres.ts";
import { server } from "../src/infrastructure/http.ts";

const containers = () => execFileSync("docker", [
  "--host", "unix:///var/run/docker.sock", "ps", "-aq", "--filter", "label=quality.lab.owner"
], { encoding: "utf8", timeout: 15000, env: {PATH: process.env.PATH, HOME: process.env.HOME} })
  .trim().split(/\s+/).filter(Boolean).sort();
const volumes = () => execFileSync("docker", [
  "--host", "unix:///var/run/docker.sock", "volume", "ls", "-q"
], {encoding:"utf8",timeout:15000,env:{PATH:process.env.PATH,HOME:process.env.HOME}}).trim().split(/\s+/).filter(Boolean).sort();
const inventory = () => ({containers:containers(),volumes:volumes()});
const auth = req => {
  // Synthetic port results only; do not use the demo token-printing entrypoint.
  const userId = new Map([["Bearer fixture-viewer","viewer"],["Bearer fixture-editor","editor"],
    ["Bearer fixture-other","other"]]).get(req.headers.authorization);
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
  const before = inventory();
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
    const first = await db.pool.connect();
    let firstPid;
    try { firstPid = (await first.query("SELECT pg_backend_pid() AS pid")).rows[0].pid; }
    finally { first.release(true); }
    const second = await db.pool.connect();
    try {
      assert.notEqual((await second.query("SELECT pg_backend_pid() AS pid")).rows[0].pid, firstPid);
      assert.deepEqual((await second.query("SELECT tenant_id,resource_id,name FROM lab.resources ORDER BY tenant_id,resource_id")).rows, initial);
    } finally { second.release(); }
    console.log("M0 real physical replacement verified");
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
      assert.deepEqual(inventory(),before);
    }
  }
});

test("cleanup after controlled failure in an owned DB scope", async () => {
  const before = inventory();
  const marker = new Error("controlled failure");
  await assert.rejects(async()=>{
    const db = await startDatabase();
    try { throw marker; } finally { await db.cleanup(); }
  }, error => error === marker);
  assert.deepEqual(inventory(), before);
});

// M0 infrastructure cases; separate from product Guarantee IDs.
test("M0-01 each physical checkout verified; mismatch never executes caller SQL", async () => {
  const calls = [];
  const fake = (id, valid) => ({
    async query(sql) { calls.push([id,sql]); return {rows:[{valid}]}; },
    release(discard) { calls.push([id,"release",discard]); },
  });
  const clients = [fake("first",true),fake("replacement",false),fake("third",true)];
  const guarded = verifiedDatabase({async connect(){return clients.shift();}}, async client=>{
    const result = await client.query("identity");
    if (!result.rows[0].valid) throw Error("mismatch");
  });
  await guarded.query("fixture");
  await assert.rejects(guarded.query("forbidden write"), /verification failed/);
  const next = await guarded.connect();
  await next.query("BEGIN");
  next.release();
  assert.deepEqual(calls, [
    ["first","identity"],["first","fixture"],["first","release",false],
    ["replacement","identity"],["replacement","release",true],
    ["third","identity"],["third","BEGIN"],["third","release",undefined],
  ]);
});

test("M0-02 ambient connection settings and ownership mismatch rejected", () => {
  for (const key of ["PGOPTIONS","PGHOST","PGPORT","PGPASSWORD","PGSERVICE","DATABASE_URL"])
    assert.throws(()=>rejectAmbientDatabaseConfig({[key]:"synthetic"}), /ambient/);
  assert.doesNotThrow(()=>rejectAmbientDatabaseConfig({PATH:"/bin"}));
  const id = "a".repeat(64);
  assert.equal(ownedContainer(id+" owner","owner",id),id);
  for (const value of [id+" other", "b".repeat(64)+" owner",id+" owner extra","invalid owner"])
    assert.throws(()=>ownedContainer(value,"owner",id), /ownership/);
});

test("M0-03 pre-aborted start and ambient config do not create resources", async () => {
  const before = inventory();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(startDatabase(controller.signal));
  const previous = process.env.PGOPTIONS;
  try {
    process.env.PGOPTIONS = "-c application_name=synthetic";
    await assert.rejects(startDatabase(),/ambient/);
  } finally {
    if (previous === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = previous;
  }
  assert.deepEqual(inventory(),before);
});

// M0: production delete boundary with a fake remover; never issue Docker commands for mismatched ownership.
test("M0-04 cleanup rejects mismatched ownership before removal", async () => {
  const id = "a".repeat(64);
  const removed = [];
  const remove = async value => { removed.push(value); };
  for (const identity of [id+" other", "b".repeat(64)+" owner", "invalid owner"]) {
    await assert.rejects(removeOwnedContainer(identity,"owner",id,remove), /ownership/);
  }
  assert.deepEqual(removed,[]);
  await removeOwnedContainer(id+" owner","owner",id,remove);
  assert.deepEqual(removed,[id]);
});

test("M0-05 startup failure after owned container creation cleans resources", async () => {
  const before = inventory();
  let reached = false;
  await assert.rejects(startDatabase(undefined, stage=>{
    if (stage === "container-created") {
      reached = true;
      throw Error("synthetic startup failure");
    }
  }), /lab database startup failed/);
  assert.equal(reached,true);
  assert.deepEqual(inventory(),before);
});

test("M0-06 abort after bootstrap prevents fixture stage and cleans resources", async () => {
  const before = inventory();
  const controller = new AbortController();
  const stages = [];
  await assert.rejects(startDatabase(controller.signal, stage=>{
    stages.push(stage);
    if (stage === "bootstrap-complete") controller.abort();
  }), /lab database startup failed/);
  assert.deepEqual(stages,["container-created","bootstrap-complete"]);
  assert.deepEqual(inventory(),before);
});

test("M0-07 abort after identity check prevents fixture and cleans resources", async () => {
  const before = inventory();
  const controller = new AbortController();
  const stages = [];
  await assert.rejects(startDatabase(controller.signal, stage=>{
    stages.push(stage);
    if (stage === "identity-verified") controller.abort();
  }), /lab database startup failed/);
  assert.deepEqual(stages,["container-created","bootstrap-complete","identity-verified"]);
  assert.deepEqual(inventory(),before);
});

test("M0-08 listener stop during startup closes loopback and cleans once", async () => {
  const app = createServer((_req,res)=>res.end("synthetic"));
  const controller = new AbortController();
  let cleanupCount = 0;
  const listener = localListener(app,async()=>{
    assert.equal(app.listening,false);
    cleanupCount++;
  });
  try {
    const opening = listener.start(controller.signal);
    controller.abort();
    const closing = listener.stop();
    assert.equal(listener.stop(),closing);
    await opening;
    await closing;
    assert.equal(app.listening,false);
    assert.equal(app.address(),null);
    assert.equal(cleanupCount,1);
    await assert.rejects(listener.start(controller.signal),/already/);
  } finally { await listener.stop(); }
});
