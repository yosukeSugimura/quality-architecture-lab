// Only reviewed checkout defines scopes; artifact contents never select jobs.
import {readFileSync,mkdirSync,writeFileSync,readdirSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {run} from "./cli.ts";
import type {Scope,Case} from "./collector.ts";
import {postgresImage} from "../../src/infrastructure/lab-db.ts";
type Plan={job:string;layer:string;manifestName:string;count:number;report:Scope["report"];command:string;parent?:string;cleanup?:string;lockfile?:boolean;physicalReplacement?:boolean};
type Entry=Case&{required:boolean;layer?:string};
const plans:Plan[]=JSON.parse(readFileSync("verification/gate/scopes.json","utf8"));
const env=process.env;
const context={commit:env.GITHUB_SHA??"",runId:env.GITHUB_RUN_ID??"",attempt:env.GITHUB_RUN_ATTEMPT??""};
const manifests=["required-cases.json","required-safety-cases.json","required-gate-cases.json"];
function identity(p:Plan){return {...context,job:p.job,node:process.version,layer:p.layer,staticCheck:"STATIC-TYPECHECK"};}
function scopes(){
  const all=new Set<string>();const used=new Set<string>();
  const sources=new Map(manifests.map(name=>{const bytes=readFileSync(join("verification",name));const parsed=JSON.parse(bytes.toString("utf8"));const entries:Entry[]=[...(parsed.cases??[]),...(parsed.checks??[])];for(const e of entries){if(e.required!==true||all.has(e.id))throw Error("manifest");all.add(e.id);}return [name,{bytes,entries}] as const;}));
  // Every reviewed manifest entry must be owned by exactly one of the eight reviewed scopes.
  if(plans.length!==8||new Set(plans.map(p=>p.job)).size!==8||all.size!==plans.reduce((n,p)=>n+p.count,0))throw Error("plan");
  const result=plans.map(p=>{const source=sources.get(p.manifestName);if(!source)throw Error("manifest");const entries=source.entries.filter(e=>p.manifestName==="required-safety-cases.json"||e.layer===p.layer);if(entries.length!==p.count)throw Error("count");
    const cases=entries.map(e=>{if(used.has(e.id))throw Error("duplicate");used.add(e.id);return {id:e.id,testName:p.report==="static"?e.id+" typecheck":e.testName,guarantees:e.guarantees??[]};});
    const scope:Scope={identity:identity(p),cases,manifestName:p.manifestName,manifest:source.bytes,report:p.report,static:p.report==="static",...(p.parent?{parent:p.parent}:{}),...(p.cleanup?{database:{image:postgresImage,version:"160016",cleanup:p.cleanup,physicalReplacement:p.physicalReplacement}}:{}),...(p.lockfile?{lockfile:readFileSync("package-lock.json")}:{})};return scope;});
  if(used.size!==all.size)throw Error("coverage");return result;
}
try{
  const [mode,dir]=process.argv.slice(2);if(!dir||process.version!=="v22.24.0")throw Error("runtime");
  const selected=scopes();
  if(mode==="prepare"){
    const scope=selected.find(s=>s.identity.job===env.GITHUB_JOB);if(!scope)throw Error("job");
    mkdirSync(dir,{recursive:true});writeFileSync(join(dir,scope.manifestName),scope.manifest,{flag:"wx"});
    writeFileSync(join(dir,"run.json"),JSON.stringify(scope.identity,null,2)+"\n",{flag:"wx"});
    if(scope.lockfile)writeFileSync(join(dir,"package-lock.json"),scope.lockfile,{flag:"wx"});
  }else if(mode==="gate"){
    const needs=JSON.parse(env.GATE_NEEDS??"{}");const expected=selected.map(s=>s.identity.job);
    const valid=Object.keys(needs).length===expected.length&&expected.every(j=>Object.hasOwn(needs,j));
    const output=env.GATE_OUTPUT;if(!output)throw Error("output");
    const names=expected.map(job=>"evidence-"+job+"-"+context.runId+"-"+context.attempt);
    let exact=false;
    try {
      const entries=readdirSync(dir);
      exact=lstatSync(dir).isDirectory()&&entries.length===names.length&&names.every(name=>entries.includes(name)&&lstatSync(join(dir,name)).isDirectory());
    }catch{/* Missing or unreadable transport is failure. */}
    process.exitCode=run(selected.map(scope=>({scope,dir:join(dir,"evidence-"+scope.identity.job+"-"+context.runId+"-"+context.attempt),jobResult:valid?needs[scope.identity.job]?.result:undefined,transport:env.GATE_TRANSPORT==="success"&&exact})),output,context);
  }else throw Error("mode");
}catch{console.error("QUALITY_GATE_ADAPTER_FAILED");process.exitCode=1;}
