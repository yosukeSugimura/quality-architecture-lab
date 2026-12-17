import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { localListener } from "../src/infrastructure/listener.ts";
import { startDatabase, validateBinding, validateIdentity } from "../src/infrastructure/lab-db.ts";
import { verifiedDatabase, rejectAmbientDatabaseConfig, ownedContainer, removeOwnedContainer } from "../src/infrastructure/verified-db.ts";

// M0 Infrastructure Safety（ADR 0003）。Product Guaranteeではなく、検証経路そのものの安全条件を確認する。
// 接続先の検証失敗時にSQLを実行しないこと、ambient設定の拒否、Ownershipを確認できない削除の拒否、
// 起動途中の中断と失敗時のCleanup、実DBの物理接続の入れ替わりを、実際のDockerで確認する。
// inventory を比較するため、専用の静かなDocker環境（GitHub-hosted runner など）でのみ実行する。

const containers = () => execFileSync("docker", [
  "--host", "unix:///var/run/docker.sock", "ps", "-aq", "--filter", "label=quality.lab.owner"
], { encoding: "utf8", timeout: 15000, env: {PATH: process.env.PATH, HOME: process.env.HOME} })
  .trim().split(/\s+/).filter(Boolean).sort();
const volumes = () => execFileSync("docker", [
  "--host", "unix:///var/run/docker.sock", "volume", "ls", "-q"
], {encoding:"utf8",timeout:15000,env:{PATH:process.env.PATH,HOME:process.env.HOME}}).trim().split(/\s+/).filter(Boolean).sort();
const inventory = () => ({containers:containers(),volumes:volumes()});

test("M0-09 connection binding and identity validators fail closed", () => {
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

test("M0-10 real database startup, physical replacement and normal cleanup", async () => {
  const before = inventory();
  const db = await startDatabase();
  try {
    const version = await db.pool.query("SHOW server_version_num");
    assert.equal(version.rows[0].server_version_num, "160016");
    console.log("PostgreSQL server_version_num=160016");
    const rows = async () => (await db.pool.query(
      "SELECT tenant_id,resource_id,name FROM lab.resources ORDER BY tenant_id,resource_id"
    )).rows;
    const initial = await rows();
    assert.equal(initial.length,3);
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
  } finally {
    await db.cleanup();
    assert.deepEqual(inventory(),before);
  }
  console.log("M0 owned database cleanup and inventory verified");
});

test("M0-11 cleanup after controlled failure in an owned DB scope", async () => {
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
