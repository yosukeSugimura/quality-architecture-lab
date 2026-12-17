import assert from "node:assert/strict";
import {test} from "node:test";
import type {TestContext} from "node:test";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,unlinkSync,symlinkSync,renameSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {collect} from "../../verification/gate/collector.ts";
import type {Scope,Identity} from "../../verification/gate/collector.ts";
import {run} from "../../verification/gate/cli.ts";
import {postgresImage} from "../../src/infrastructure/lab-db.ts";

// I-06 → G-02 / G-03: 実際のcollector・CLI・CI Adapterを、一時ディレクトリ上の合成Evidenceで実行する。
// Docker・ネットワーク・GitHub APIは使わない。Jobの結果やArtifact取得結果は引数・環境変数で注入する。
// 各Caseは、まず正常なFixture（正常対照）が成功することを前提に、1か所だけ壊して失敗を確認する。
// 判定の全組み合わせは U-02 で検証済みのため、ここでは繰り返さない。
const identity:Identity={commit:"a".repeat(40),runId:"123",attempt:"1",job:"gate-unit",node:"v22.24.0",layer:"gate-unit",staticCheck:"STATIC-TYPECHECK"};
const items=[{id:"U02-01",testName:"U02-01 one",guarantees:["U-02"]},{id:"U02-02",testName:"U02-02 two",guarantees:["U-02"]}];
const manifest=Buffer.from(JSON.stringify({cases:items}));
const block=(n:number,name:string,indent="")=>indent+"# Subtest: "+name+"\n"+indent+"ok "+n+" - "+name+"\n"+indent+"  ---\n"+indent+"  duration_ms: 1\n"+indent+"  ...\n";
const totals=(n:number)=>"# tests "+n+"\n# suites 0\n# pass "+n+"\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 2\n";
const report="TAP version 13\n"+block(1,items[0].testName)+block(2,items[1].testName)+"1..2\n"+totals(2);
const image="postgres:16.16@sha256:"+"b".repeat(64);
const nested="TAP version 13\n# Subtest: owned suite\n"+block(1,items[0].testName,"    ")+block(2,items[1].testName,"    ")+"    1..2\n# PostgreSQL server_version_num=160016\n# cleanup verified\nok 1 - owned suite\n  ---\n  duration_ms: 2\n  ...\n1..1\n"+totals(3);
// 正常対照となる合成Evidence一式（Flat Report、Static付き）を一時ディレクトリに作る。
// put で1ファイルだけ差し替え、他の条件はすべて正常なまま失敗分類を1つずつ確認する。
// dbScope / db() は Nested Report・DB Runtime・Lockfile を伴う実DB Scope相当の正常対照。
// 一時ディレクトリはテスト終了時に削除する。
function fixture(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),"gate-fixture-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,"evidence"),out=join(root,"out");mkdirSync(dir);mkdirSync(out);
  const put=(name:string,value:string|Buffer)=>writeFileSync(join(dir,name),value);
  const putOut=(name:string,value:string)=>writeFileSync(join(out,name),value);
  const scope:Scope={identity,cases:items,manifestName:"required-gate-cases.json",manifest,report:"unit",static:true};
  put(scope.manifestName,manifest);put("run.json",JSON.stringify(identity));put("unit.tap",report);put("unit.exit","0\n");put("static.exit","0\n");put("static.log","> tsc --noEmit\n");
  const dbScope:Scope={...scope,parent:"owned suite",database:{image,version:"160016",cleanup:"cleanup verified"},lockfile:Buffer.from("locked")};
  const db=()=>{put("unit.tap",nested);put("postgres-image.txt",image+"\n");put("image-digests.json",JSON.stringify([image]));put("package-lock.json","locked");};
  const context={commit:identity.commit,runId:identity.runId,attempt:identity.attempt};
  const cli=()=>{const mp=join(root,"manifest.json");writeFileSync(mp,manifest);const config=join(root,"config.json");writeFileSync(config,JSON.stringify({context,scopes:[{scope:{...scope,manifestPath:mp},dir,jobResult:"success",transport:true}]}));return spawnSync(process.execPath,["--experimental-strip-types","verification/gate/cli.ts",config,out],{encoding:"utf8",timeout:10000});};
  return {dir,out,put,putOut,scope,dbScope,db,context,cli};
}

test("I06-01 valid flat report and CLI exit zero",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  assert.deepEqual(collect(scope,dir,"success",true),{pass:true,issues:[]});assert.equal(cli().status,0);assert.equal(JSON.parse(readFileSync(join(out,"gate.json"),"utf8")).pass,true);
});

test("I06-02 missing artifact file fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  unlinkSync(join(dir,"unit.tap"));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-03 unexpected artifact file fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("extra.txt","synthetic-secret");
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-04 manifest mismatch fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("required-gate-cases.json","{}");
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-05 wrong execution identity fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  for(const key of ["commit","runId","attempt","job"] as const){put("run.json",JSON.stringify({...identity,[key]:"wrong"}));assert.equal(collect(scope,dir,"success",true).pass,false);}
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-06 runner exit malformed or nonzero fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  for(const value of ["1\n","00\n","0\n0\n","0\n\n",""]){put("unit.exit",value);assert.equal(collect(scope,dir,"success",true).pass,false);}
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-07 independent job failure skip cancellation fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  for(const status of ["failure","skipped","cancelled",undefined])assert.deepEqual(collect(scope,dir,status,true),{pass:false,issues:[{code:"JOB_NOT_SUCCESS",job:identity.job}]});
  assert.equal(collect(scope,dir,"success",true).pass,true);
});

test("I06-08 transport failure fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  assert.deepEqual(collect(scope,dir,"success",false),{pass:false,issues:[{code:"TRANSPORT_FAILED",job:identity.job}]});
  assert.equal(collect(scope,dir,"success",true).pass,true);
});

test("I06-09 truncated report fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.split("# tests")[0]);
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-10 unexpected report result fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.replaceAll("U02-01 one","U02-99 synthetic-secret"));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-11 skip or todo directive fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  for(const directive of [" # SKIP"," # TODO"]){put("unit.tap",report.replace("ok 1 - U02-01 one","ok 1 - U02-01 one"+directive));assert.equal(collect(scope,dir,"success",true).pass,false);}
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-12 duplicate result fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.replaceAll("U02-02 two","U02-01 one"));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-13 missing result with forged summary fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.replace(block(2,"U02-02 two"),""));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-14 static failure blocks collection",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("static.exit","1\n");
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-15 invalid UTF8 fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  writeFileSync(join(dir,"unit.tap"),Buffer.from([0xff]));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-16 oversized report fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap","x".repeat(2*1024*1024+1));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-17 failed result and forged pass totals fail",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.replace("ok 1 - U02-01 one","not ok 1 - U02-01 one"));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-18 valid nested DB evidence passes",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  db();
  
  assert.deepEqual(collect(dbScope,dir,"success",true),{pass:true,issues:[]});
});

test("I06-19 failed parent rejects DB evidence",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  db();
  put("unit.tap",nested.replace("ok 1 - owned suite","not ok 1 - owned suite"));
  assert.equal(collect(dbScope,dir,"success",true).pass,false);
});

test("I06-20 wrong runtime or missing cleanup fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  db();
  put("postgres-image.txt","wrong\n");assert.equal(collect(dbScope,dir,"success",true).pass,false);put("postgres-image.txt",image+"\n");put("unit.tap",nested.replace("# cleanup verified\n",""));
  assert.equal(collect(dbScope,dir,"success",true).pass,false);
});

test("I06-21 wrong lockfile fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  db();
  put("package-lock.json","wrong");
  assert.equal(collect(dbScope,dir,"success",true).pass,false);
});

test("I06-22 diagnostics and CLI failure do not echo raw input",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  put("unit.tap",report.replaceAll("U02-01 one","U02-99 synthetic-secret"));
  const r=cli();assert.equal(r.status,1);for(const name of ["gate.json","summary.md"])assert.ok(!readFileSync(join(out,name),"utf8").includes("synthetic-secret"));
});

test("I06-23 symlink evidence rejected",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  unlinkSync(join(dir,"unit.tap"));symlinkSync(join(dir,"static.log"),join(dir,"unit.tap"));
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-24 output write failure returns nonzero",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  putOut("gate.json","existing");
  assert.equal(run([{scope,dir,jobResult:"success",transport:true}],out,context),1);
});

test("I06-25 malformed TAP plan or numbering fails",t=>{
  const {dir,out,put,putOut,scope,dbScope,db,context,cli}=fixture(t);
  for(const bad of [report.replace("1..2","1..3"),report.replace("ok 2 -","ok 3 -"),report.replace("TAP version 13","TAP version 12"),report+"Bail out!\n",report.replace("  duration_ms: 1"," duration_ms: 1"),report.replace("  duration_ms: 1","  ok 9 - hidden"),report.replace("  ...\n",""),report.replace("  duration_ms: 1","  ---")]){put("unit.tap",bad);assert.equal(collect(scope,dir,"success",true).pass,false);}
  assert.equal(collect(scope,dir,"success",true).pass,false);
});

test("I06-26 actual Node TAP flat and nested subprocess reports",t=>{
  const {dir,put,scope,dbScope,db}=fixture(t);
  const source=join(dir,"..","report.mjs");
  for(const nested of [false,true]){
    const body='import {test} from "node:test";\n'+(nested?'test("owned suite",async t=>{await t.test("U02-01 one",()=>{});await t.test("U02-02 two",()=>{});console.log("PostgreSQL server_version_num=160016");console.log("cleanup verified");});':'test("U02-01 one",()=>{});test("U02-02 two",()=>{});');
    writeFileSync(source,body);
    // 実際の node:test の出力形式を確認するため、独立したTest Runnerを起動する。
    // 親のテスト実行から NODE_TEST_CONTEXT を継承すると子が入れ子の実行と見なされ、
    // TAPを出力せずに exit 0 で終わる（phase4-b.md の Run #2 で再現・記録）。
    // Start an independent runner, not a recursive child of node:test.
    const env={...process.env};delete env.NODE_TEST_CONTEXT;
    const r=spawnSync(process.execPath,["--test","--test-reporter=tap",source],{encoding:"utf8",timeout:10000,env});
    assert.equal(r.status,0);assert.ok(r.stdout.startsWith("TAP version 13\n"),"independent runner must emit TAP");
    if(nested)db();put("unit.tap",r.stdout);
    assert.deepEqual(collect(nested?dbScope:scope,dir,"success",true),{pass:true,issues:[]});
  }
});

// CI Adapter（ci.ts）自体の検証。Adapterの needs 照合・Scope集合照合に誤りがあると、
// collectorが正しくても実際のCIでは誤判定になるため、本物のAdapterをサブプロセスで実行する。
// 期待集合は実際の scopes.json とManifestから作り、Producer（prepare）が書いた識別情報を使う。
// C adapter: the real ci.ts subprocess with the reviewed eight-scope plan. Its own
// prepare mode produces manifest/identity; synthetic reports complete each scope.
// The full positive control (exit 0) makes every rejection below attributable.
type Plan={job:string;layer:string;manifestName:string;report:string;parent?:string;cleanup?:string;physicalReplacement?:boolean};
function adapterFixture(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),"gate-adapter-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const plans:Plan[]=JSON.parse(readFileSync("verification/gate/scopes.json","utf8"));
  const ctx={GITHUB_SHA:"c".repeat(40),GITHUB_RUN_ID:"456",GITHUB_RUN_ATTEMPT:"2"};
  const exec=(args:string[],env:Record<string,string>)=>spawnSync(process.execPath,["--experimental-strip-types","verification/gate/ci.ts",...args],{encoding:"utf8",timeout:20000,env:{PATH:process.env.PATH??"",...ctx,...env}});
  const input=join(root,"input");
  const dirOf=(job:string,attempt=ctx.GITHUB_RUN_ATTEMPT)=>join(input,"evidence-"+job+"-"+ctx.GITHUB_RUN_ID+"-"+attempt);
  for(const p of plans){
    const dir=dirOf(p.job);
    assert.equal(exec(["prepare",dir],{GITHUB_JOB:p.job}).status,0,"adapter prepare requires the pinned Node runtime");
    const write=(name:string,value:string)=>writeFileSync(join(dir,name),value);
    if(p.report==="static"){write("static.log","> tsc --noEmit\n");write("static.exit","0\n");continue;}
    const entries:{layer?:string;testName:string}[]=JSON.parse(readFileSync(join("verification",p.manifestName),"utf8")).cases;
    const names=entries.filter(e=>p.manifestName==="required-safety-cases.json"||e.layer===p.layer).map(e=>e.testName);
    const diagnostics=p.cleanup?["# PostgreSQL server_version_num=160016",...(p.physicalReplacement?["# M0 real physical replacement verified"]:[]),"# "+p.cleanup].map(x=>x+"\n").join(""):"";
    const body=names.map((name,i)=>block(i+1,name,p.parent?"    ":"")).join("");
    write(p.report+".tap",p.parent
      ?"TAP version 13\n# Subtest: "+p.parent+"\n"+body+"    1.."+names.length+"\n"+diagnostics+"ok 1 - "+p.parent+"\n  ---\n  duration_ms: 2\n  ...\n1..1\n"+totals(names.length+1)
      :"TAP version 13\n"+body+diagnostics+"1.."+names.length+"\n"+totals(names.length));
    write(p.report+".exit","0\n");
    if(p.cleanup){write("postgres-image.txt",postgresImage+"\n");write("image-digests.json",JSON.stringify(["postgres@"+postgresImage.split("@")[1]]));}
  }
  const needs=Object.fromEntries(plans.map(p=>[p.job,{result:"success",outputs:{}}]));
  let n=0;
  const gate=(needsValue:unknown=needs,transport="success")=>{
    const out=join(root,"out-"+n++);mkdirSync(out);
    const r=exec(["gate",input],{GATE_NEEDS:typeof needsValue==="string"?needsValue:JSON.stringify(needsValue),GATE_TRANSPORT:transport,GATE_OUTPUT:out});
    let codes:string[]|undefined;
    try{const d=JSON.parse(readFileSync(join(out,"gate.json"),"utf8"));assert.equal(d.pass,r.status===0);codes=d.issues.map((i:{code:string;job?:string})=>i.code+":"+i.job).sort();}catch{codes=undefined;}
    return {status:r.status,codes};
  };
  const all=(code:string)=>plans.map(p=>code+":"+p.job).sort();
  return {root,plans,needs,gate,all,dirOf};
}

test("I06-27 CI adapter binds exact required job outcomes",t=>{
  const {needs,gate,all}=adapterFixture(t);
  assert.deepEqual(gate(),{status:0,codes:[]});
  const {safety,...missing}=needs;
  for(const bad of [missing,{...needs,extra:{result:"success"}}])assert.deepEqual(gate(bad),{status:1,codes:all("JOB_NOT_SUCCESS")});
  for(const result of ["failure","skipped","cancelled"])assert.deepEqual(gate({...needs,"real-db":{result}}),{status:1,codes:["JOB_NOT_SUCCESS:real-db"]});
  assert.equal(gate("not json").status,1);
  assert.deepEqual(gate(),{status:0,codes:[]});
});

test("I06-28 CI adapter accepts only exact current attempt scope set",t=>{
  const {root,gate,all,dirOf}=adapterFixture(t);
  assert.deepEqual(gate(),{status:0,codes:[]});
  for(const transport of ["failure","skipped",""])assert.deepEqual(gate(undefined,transport),{status:1,codes:all("TRANSPORT_FAILED")});
  const moved=join(root,"moved");
  renameSync(dirOf("real-db"),moved);
  assert.deepEqual(gate(),{status:1,codes:all("TRANSPORT_FAILED")});
  writeFileSync(dirOf("real-db"),"not a directory");
  assert.deepEqual(gate(),{status:1,codes:all("TRANSPORT_FAILED")});
  unlinkSync(dirOf("real-db"));renameSync(moved,dirOf("real-db"));
  cpSync(dirOf("static"),dirOf("static","1"),{recursive:true});
  assert.deepEqual(gate(),{status:1,codes:all("TRANSPORT_FAILED")});
  rmSync(dirOf("static","1"),{recursive:true});
  const identity=join(dirOf("gate-unit"),"run.json"),current=readFileSync(identity,"utf8");
  writeFileSync(identity,current.replace('"attempt": "2"','"attempt": "1"'));
  assert.deepEqual(gate(),{status:1,codes:["IDENTITY_MISMATCH:gate-unit"]});
  writeFileSync(identity,current);
  assert.deepEqual(gate(),{status:0,codes:[]});
});
