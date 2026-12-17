import {readFileSync,readdirSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {decide} from "./decision.ts";
import type {Result} from "./decision.ts";

export type Identity = {commit:string;runId:string;attempt:string;job:string;node:string;layer:string;staticCheck:string};
export type Case = {id:string;testName:string;guarantees:readonly string[]};
export type Scope = {identity:Identity;cases:readonly Case[];manifestName:string;manifest:Buffer;report:"unit"|"integration"|"safety"|"static";parent?:string;database?:{image:string;version:string;cleanup:string;physicalReplacement?:boolean};lockfile?:Buffer;static:boolean};
export type Issue = {code:string;job?:string;id?:string;guarantees?:readonly string[]};
export type Outcome = {pass:boolean;issues:Issue[]};
const MAX=2*1024*1024;
const token=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(x)&&!/\s/.test(x);
const digits=(x:unknown)=>typeof x==="string"&&/^[1-9][0-9]*$/.test(x)&&!/\s/.test(x);
export function validIdentity(x:Identity):boolean {
  return /^[a-f0-9]{40}$/.test(x.commit)&&x.commit.length===40&&digits(x.runId)&&digits(x.attempt)&&token(x.job)&&token(x.layer)&&x.node==="v22.24.0"&&x.staticCheck==="STATIC-TYPECHECK";
}
function bytes(dir:string,name:string):Buffer {
  const path=join(dir,name),st=lstatSync(path);
  if(!st.isFile()||st.size>MAX)throw Error("file");
  const b=readFileSync(path);if(b.length>MAX)throw Error("size");return b;
}
function text(b:Buffer):string{return new TextDecoder("utf-8",{fatal:true}).decode(b);}
function equalKeys(a:string[],b:string[]):boolean{return a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));}
function exactIdentity(raw:unknown,want:Identity):boolean {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
  const v=raw as Record<string,unknown>;
  return equalKeys(Object.keys(v),Object.keys(want))&&Object.entries(want).every(([k,value])=>v[k]===value);
}
// Narrow Node TAP 13 success/failure grammar: flat or one reviewed parent.
// Diagnostic YAML is never interpreted as a result or emitted.
function tap(raw:string,scope:Scope):Result[] {
  const lines=raw.replace(/\r\n/g,"\n").split("\n");
  const header=lines.indexOf("TAP version 13");
  if(header<0||lines.filter(x=>x==="TAP version 13").length!==1)throw Error("tap");
  const pre=lines.slice(0,header).filter(Boolean);
  if(pre.length!==0&&(pre.length!==2||!/^> quality-architecture-lab@[^ ]+ test:[a-z:-]+$/.test(pre[0])||!/^> node --experimental-strip-types --test --test-reporter=tap [A-Za-z0-9/_. -]+$/.test(pre[1])))throw Error("preamble");
  const names=new Map(scope.cases.map(c=>[c.testName,c.id]));
  const results:Result[]=[];const totals=new Map<string,number>();const diagnostics=new Set<string>();
  let rootPlan=false,childPlan=false,parent=false,parentStart=false,yaml=false,yamlIndent="",pending:string|undefined,afterResult=false,lastIndent="";
  const indent=scope.parent?"    ":"";
  for(const line of lines.slice(header+1)){
    if(yaml){
      if(line===yamlIndent+"..."){yaml=false;continue;}
      if(!line.startsWith(yamlIndent))throw Error("yaml indentation");
      const field=line.slice(yamlIndent.length);
      // Node TAP emits diagnostic keys at the marker's indentation.
      // Deeper lines are opaque YAML values, never TAP results.
      if(!/^(?:[A-Za-z_][A-Za-z0-9_-]*:| +\S| *$)/.test(field))throw Error("yaml field");
      if(/^ *(?:---|\.\.\.|(?:not ok|ok)\b|Bail out!|\d+\.\.\d+)/.test(field))throw Error("yaml structure");
      continue;
    }
    const y=/^( +)---$/.exec(line);if(y){if(!afterResult||y[1]!==lastIndent+"  ")throw Error("yaml");yaml=true;yamlIndent=y[1];afterResult=false;continue;}
    if(!line)continue;
    afterResult=false;
    if(!scope.parent&&line.startsWith("# Subtest: ")){if(rootPlan||pending)throw Error("subtest");pending=line.slice(11);continue;}
    if(line.startsWith("# ")){
      const m=/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ([0-9]+(?:\.[0-9]+)?)$/.exec(line);
      if(m){if(!rootPlan||totals.has(m[1]))throw Error("totals");totals.set(m[1],Number(m[2]));}
      else if(scope.parent&&line==="# Subtest: "+scope.parent&&!parentStart&&!rootPlan){parentStart=true;pending=undefined;}
      else {if(rootPlan||/^# (Subtest:|tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(line))throw Error("comment");diagnostics.add(line.slice(2));}
      continue;
    }
    if(scope.parent&&line==="ok 1 - "+scope.parent){if(!parentStart||!childPlan||parent||rootPlan)throw Error("parent");parent=true;pending=undefined;afterResult=true;lastIndent="";continue;}
    if(line==="1.."+(scope.parent?1:scope.cases.length)){if(pending||rootPlan||(scope.parent?!parent:results.length!==scope.cases.length))throw Error("plan");rootPlan=true;pending=undefined;continue;}
    if(scope.parent&&line==="    1.."+scope.cases.length){if(pending||!parentStart||childPlan||results.length!==scope.cases.length)throw Error("child plan");childPlan=true;pending=undefined;continue;}
    if(scope.parent&&line.startsWith("    # ")&&!line.startsWith("    # Subtest: ")){if(!parentStart||parent||rootPlan)throw Error("parent diagnostic");diagnostics.add(line.slice(6));continue;}
    if(rootPlan||childPlan)throw Error("order");
    if(line.startsWith(indent+"# Subtest: ")){if(scope.parent&&!parentStart)throw Error("parent start");if(pending)throw Error("subtest");pending=line.slice(indent.length+11);continue;}
    const m=/^( *)(not ok|ok) ([1-9][0-9]*) - (.+)$/.exec(line);
    if(!m||m[1]!==indent||(scope.parent&&!parentStart)||Number(m[3])!==results.length+1||m[4]!==pending||!names.has(m[4]))throw Error("result");
    results.push({id:names.get(m[4])!,status:m[2]==="ok"?"pass":"fail"});pending=undefined;afterResult=true;lastIndent=indent;
  }
  const count=scope.cases.length+(scope.parent?1:0);
  if(yaml||!rootPlan||pending||scope.parent&&!parent||totals.get("tests")!==count||totals.get("pass")!==count||totals.get("suites")!==0||!Number.isFinite(totals.get("duration_ms"))||["fail","cancelled","skipped","todo"].some(k=>totals.get(k)!==0))throw Error("summary");
  if(scope.database&&(!diagnostics.has("PostgreSQL server_version_num="+scope.database.version)||!diagnostics.has(scope.database.cleanup)||(scope.database.physicalReplacement&&!diagnostics.has("M0 real physical replacement verified"))))throw Error("runtime diagnostic");
  return results;
}
export function collect(scope:Scope,dir:string,jobResult:unknown,transport:unknown):Outcome {
  const issues:Issue[]=[];
  const fail=(code:string):Outcome=>({pass:false,issues:[{code,...(validIdentity(scope.identity)?{job:scope.identity.job}:{})}]});
  if(!validIdentity(scope.identity)||!["unit","integration","safety","static"].includes(scope.report)||!token(scope.manifestName.replace(/\.json$/,""))||!scope.manifestName.endsWith(".json")||!scope.cases.length||scope.cases.some(c=>!token(c.id)||!c.testName.startsWith(c.id+" ")||c.guarantees.some(g=>!token(g)))||new Set(scope.cases.map(c=>c.id)).size!==scope.cases.length||new Set(scope.cases.map(c=>c.testName)).size!==scope.cases.length)return fail("INVALID_PLAN");
  if(jobResult!=="success")return fail("JOB_NOT_SUCCESS");
  if(transport!==true)return fail("TRANSPORT_FAILED");
  const files=[scope.manifestName,"run.json",...(scope.report==="static"?[]:[scope.report+".tap",scope.report+".exit"]),...(scope.static?["static.log","static.exit"]:[]),...(scope.database?["postgres-image.txt","image-digests.json"]:[]),...(scope.lockfile?["package-lock.json"]:[])];
  try {
    if(!lstatSync(dir).isDirectory()||!equalKeys(readdirSync(dir),files))return fail("FILE_SET");
    if(!bytes(dir,scope.manifestName).equals(scope.manifest))return fail("MANIFEST_MISMATCH");
    if(!exactIdentity(JSON.parse(text(bytes(dir,"run.json"))),scope.identity))return fail("IDENTITY_MISMATCH");
    if(scope.report!=="static"&&!["0","0\n"].includes(text(bytes(dir,scope.report+".exit"))))return fail("RUNNER_EXIT");
    if(scope.static&&(!["0","0\n"].includes(text(bytes(dir,"static.exit")))||!text(bytes(dir,"static.log")).split(/\r?\n/).includes("> tsc --noEmit")))return fail("STATIC_FAILED");
    if(scope.lockfile&&!bytes(dir,"package-lock.json").equals(scope.lockfile))return fail("LOCKFILE_MISMATCH");
    if(scope.database){
      const image=text(bytes(dir,"postgres-image.txt")).trim();
      const digests:unknown=JSON.parse(text(bytes(dir,"image-digests.json")));
      if(!/^postgres:16\.16@sha256:[a-f0-9]{64}$/.test(scope.database.image)||scope.database.image.length!=="postgres:16.16@sha256:".length+64||image!==scope.database.image||!Array.isArray(digests)||!digests.some(d=>typeof d==="string"&&d.endsWith("@"+scope.database!.image.split("@")[1])))return fail("RUNTIME_MISMATCH");
    }
    if(scope.report==="static")return scope.static&&scope.cases.length===1&&scope.cases[0].id==="STATIC-TYPECHECK"?{pass:true,issues:[]}:fail("INVALID_PLAN");
    let observed:Result[];
    try{observed=tap(text(bytes(dir,scope.report+".tap")),scope);}catch{return fail("INVALID_REPORT");}
    const result=decide(scope.cases.map(c=>c.id),observed);
    for(const r of result.reasons){const c=scope.cases.find(c=>c.id===r.id);issues.push({code:r.code,job:scope.identity.job,...(c?{id:c.id,guarantees:c.guarantees}:{})});}
    return {pass:result.pass,issues};
  }catch{return fail("INVALID_EVIDENCE");}
}
