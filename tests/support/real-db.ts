import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import type { TestContext } from "node:test";
import { startDatabase } from "../../src/infrastructure/lab-db.ts";
import { repository } from "../../src/infrastructure/postgres.ts";
import { server } from "../../src/infrastructure/http.ts";
import { localListener } from "../../src/infrastructure/listener.ts";
import type { Repository } from "../../src/application/resource.ts";

export type Snapshot = {
  memberships: {tenant_id:string;user_id:string;role:string}[];
  resources: {tenant_id:string;resource_id:string;name:string}[];
};
export const longId = "x".repeat(64);
const memberships = [
  ["a","editor","editor"], ["a","viewer","viewer"],
  ["b","editor","viewer"], ["b","other","editor"],
  [longId,"editor","editor"],
] as const;
const resources = [
  ["a","same","Alpha"], ["a","Same","Capital"],
  ["a","x","Short"], ["a",longId,"Long resource"],
  ["b","same","Beta"], ["b","only-b","Only B"],
  [longId,"x","Long tenant"],
] as const;

function inventory() {
  const docker = (...args:string[]) => execFileSync("docker",[
    "--host","unix:///var/run/docker.sock",...args
  ],{encoding:"utf8",timeout:15000,env:{PATH:process.env.PATH,HOME:process.env.HOME}})
    .trim().split(/\s+/).filter(Boolean).sort();
  return {containers:docker("ps","-aq","--filter","label=quality.lab.owner"),volumes:docker("volume","ls","-q")};
}

// 実DB Suiteの共通基盤。
// - DBは startDatabase が起動する、この実行だけが所有する使い捨てコンテナ。
// - 実行前後で、lab label付きコンテナとvolumeのinventoryが一致することを確認する（Cleanup / Resource Leak の検証）。
//   inventoryの比較は、他の作業が同時にコンテナを作らない専用のDocker環境でのみ意味を持つ。
// - snapshot は Repository とは別のSQLで全行を読む。Repositoryと同じtenant条件の漏れを
//   期待値側に持ち込まないため。
// - "PostgreSQL server_version_num=..." と Cleanup完了の行は、Quality Gate が Runtime / Cleanup
//   Evidence として照合する（文言を変えるとGateが失敗する）。
export async function realDbSuite(t:TestContext, milestone:"M2b"|"M2c" = "M2b") {
  // Only run on an explicitly selected isolated, quiet Docker runner.
  const before = inventory();
  // Register inventory verification before startup, so failure before acquisition is covered.
  let db: Awaited<ReturnType<typeof startDatabase>> | undefined;
  t.after(async()=>{
    try {await db?.cleanup();}
    finally {assert.deepEqual(inventory(),before);}
    console.log(milestone + " owned database cleanup and inventory verified");
  });
  const owned = await startDatabase();
  db = owned;
  const version = await owned.pool.query("SHOW server_version_num");
  assert.equal(version.rows[0].server_version_num,"160016");
  console.log("PostgreSQL server_version_num=160016");
  const repo = repository(owned.pool);

  async function snapshot():Promise<Snapshot> {
    const m = await owned.pool.query<Snapshot["memberships"][number]>(
      "SELECT tenant_id,user_id,role FROM lab.memberships ORDER BY tenant_id,user_id");
    const r = await owned.pool.query<Snapshot["resources"][number]>(
      "SELECT tenant_id,resource_id,name FROM lab.resources ORDER BY tenant_id,resource_id");
    return {memberships:m.rows,resources:r.rows};
  }
  async function reset() {
    // Same verified physical client for the transaction; fixed lab tables only.
    const client = await owned.pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM lab.resources");
      await client.query("DELETE FROM lab.memberships");
      for (const row of memberships) await client.query("INSERT INTO lab.memberships(tenant_id,user_id,role) VALUES ($1,$2,$3)",[...row]);
      for (const row of resources) await client.query("INSERT INTO lab.resources(tenant_id,resource_id,name) VALUES ($1,$2,$3)",[...row]);
      const result = await client.query("COMMIT");
      assert.equal(result.command,"COMMIT");
      committed = true;
    } finally {
      if (!committed) {try {await client.query("ROLLBACK");} catch {/* discard */}}
      client.release(!committed);
    }
    const state = await snapshot();
    assert.equal(state.memberships.length,memberships.length);
    assert.equal(state.resources.length,resources.length);
    for (const [tenant_id,user_id,role] of memberships) assert.ok(state.memberships.some(r=>r.tenant_id===tenant_id&&r.user_id===user_id&&r.role===role));
    for (const [tenant_id,resource_id,name] of resources) assert.ok(state.resources.some(r=>r.tenant_id===tenant_id&&r.resource_id===resource_id&&r.name===name));
    return state;
  }
  async function http(c:TestContext,userId:string, delegate:Repository = repo) {
    const calls:string[][] = [];
    const observed:Repository = {
      async membership(tenant,user){calls.push(["membership",tenant,user]);return delegate.membership(tenant,user);},
      async read(tenant,id){calls.push(["read",tenant,id]);return delegate.read(tenant,id);},
      async update(tenant,id,name){calls.push(["update",tenant,id,name]);return delegate.update(tenant,id,name);},
    };
    const app = server(observed,()=>{calls.push(["auth"]);return {kind:"authenticated",userId};});
    const listener = localListener(app,async()=>{});
    c.after(async()=>{await listener.stop();assert.equal(app.listening,false);});
    await listener.start(new AbortController().signal);
    const address = app.address();
    assert.ok(address && typeof address!=="string");
    assert.equal(address.address,"127.0.0.1");
    const port = address.port;
    // Raw origin-form path: preserve invalid escapes/encoded slash and empty segments.
    // No redirects, proxy, arbitrary host or external URL accepted.
    function request(path:string,method:"GET"|"PATCH"="GET",body?:string,contentType="application/json"):Promise<{status:number|undefined;body:unknown}> {
      assert.ok(path.startsWith("/")&&!path.startsWith("//"));
      return new Promise((resolve,reject)=>{
        const req = httpRequest({hostname:"127.0.0.1",port,path,method,
          agent:false,headers:body===undefined?{}:{"content-type":contentType,"content-length":Buffer.byteLength(body)},
          signal:AbortSignal.timeout(3000)},res=>{
          const chunks:Buffer[]=[];
          res.on("data",chunk=>chunks.push(Buffer.from(chunk)));
          res.on("error",reject);
          res.on("end",()=>{
            try {
              assert.match(res.headers["content-type"]??"",/^application\/json(?:;|$)/i);
              resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString("utf8"))});
            } catch(e){reject(e);}
          });
        });
        req.on("error",reject);
        req.end(body);
      });
    }
    return {calls,request};
  }
  return {db:owned,repo,snapshot,reset,http};
}

export function changedOnly(before:Snapshot,tenant:string,id:string,name:string):Snapshot {
  assert.equal(before.resources.filter(r=>r.tenant_id===tenant&&r.resource_id===id).length,1);
  return {...before,resources:before.resources.map(r=>r.tenant_id===tenant&&r.resource_id===id?{...r,name}:r)};
}
