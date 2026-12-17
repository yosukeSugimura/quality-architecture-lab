import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient, QueryResultRow } from "pg";
import type { VerifiedDatabase } from "../../src/infrastructure/verified-db.ts";
import { repository } from "../../src/infrastructure/postgres.ts";
import { realDbSuite, changedOnly } from "../support/real-db.ts";

// I-05（実DB側）: 実際の制約違反によるTransaction失敗と、実際の0件更新を再現し、
// SQLの実行順（BEGIN / UPDATE / ROLLBACK / release）と全行の不変を確認する。
// M2b とは別の所有DBを使い、Fixtureやschemaを共有しない。
// Observe real query outcomes, not synthetic failures. The only acquired clients
// come from the existing identity-checked database. Do not log SQL values.
function observeTransactions(db:VerifiedDatabase) {
  const events:unknown[][] = [];
  const observed:VerifiedDatabase = {
    query: db.query,
    async connect() {
      const client = await db.connect();
      events.push(["checkout"]);
      // Narrow test seam for the string/values promise form used by repository.update.
      // All actual queries and releases delegate to the verified physical client.
      return new Proxy<PoolClient>(client,{
        get(target,key) {
          if (key==="query") return async <R extends QueryResultRow>(sql:string,values?:unknown[]) => {
            const operation = sql.split(" ",1)[0];
            try {
              const result = await target.query<R>(sql,values);
              events.push([operation,result.command,result.rowCount]);
              return result;
            } catch(error) {
              events.push([operation,"error",(error as {code?:string})?.code]);
              throw error;
            }
          };
          if (key==="release") return (discard?:boolean|Error) => {
            target.release(discard);
            events.push(["release",discard===true]);
          };
          const value = Reflect.get(target,key,target);
          return typeof value==="function" ? value.bind(target) : value;
        }
      });
    }
  };
  return {repo:repository(observed),events};
}

// A distinct owned DB for the failure suite; no change to the M2b fixture or schema.
test("M2c owned transaction failure suite", async t => {
  const lab = await realDbSuite(t,"M2c");
  await t.test("I05-01 real constraint failure rolls back and recovers", async c => {
    const before = await lab.reset();
    // Fixed test-only constraint, solely on the acquired disposable DB.
    // The entire owned DB is destroyed by the parent even if this case fails.
    await lab.db.pool.query("ALTER TABLE lab.resources ADD CONSTRAINT m2c_reject_name CHECK (name <> 'Rejected')");
    const observed = observeTransactions(lab.db.pool);
    const h = await lab.http(c,"editor",observed.repo);
    const path = "/tenants/a/resources/same";
    assert.deepEqual(await h.request(path,"PATCH",'{"name":"Rejected"}'),
      {status:500,body:{code:"INTERNAL_ERROR"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Rejected"]]);
    assert.deepEqual(observed.events,[
      ["checkout"],["BEGIN","BEGIN",null],["UPDATE","error","23514"],
      ["ROLLBACK","ROLLBACK",null],["release",true]
    ]);
    assert.deepEqual(await lab.snapshot(),before);
    // Explicit separate client request, not an automatic retry.
    h.calls.length = 0;
    observed.events.length = 0;
    assert.deepEqual(await h.request(path,"PATCH",'{"name":"Recovered"}'),
      {status:200,body:{id:"same",name:"Recovered"}});
    assert.deepEqual(h.calls,[["auth"],["membership","a","editor"],["read","a","same"],["update","a","same","Recovered"]]);
    assert.deepEqual(observed.events,[
      ["checkout"],["BEGIN","BEGIN",null],["UPDATE","UPDATE",1],
      ["COMMIT","COMMIT",null],["release",false]
    ]);
    assert.deepEqual(await lab.snapshot(),changedOnly(before,"a","same","Recovered"));
  });

  await t.test("I05-03-db real zero row update rolls back without changes", async () => {
    const before = await lab.reset();
    const observed = observeTransactions(lab.db.pool);
    // only-b exists in B, not A: verify real zero-row result, not a mocked count.
    assert.deepEqual(await observed.repo.update("a","only-b","Changed"),{kind:"missing"});
    assert.deepEqual(observed.events,[
      ["checkout"],["BEGIN","BEGIN",null],["UPDATE","UPDATE",0],
      ["ROLLBACK","ROLLBACK",null],["release",false]
    ]);
    assert.deepEqual(await lab.snapshot(),before);
  });
});
