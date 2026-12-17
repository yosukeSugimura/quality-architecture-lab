import {readFileSync,writeFileSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {collect,validIdentity} from "./collector.ts";
import type {Scope,Outcome,Identity} from "./collector.ts";

// Trusted invocation/config is separate from extracted evidence. The CI
// adapter in C owns checkout/needs/download context and exact scope selection.
export function run(scopes:readonly {scope:Scope;dir:string;jobResult:unknown;transport:unknown}[],output:string,context:Pick<Identity,"commit"|"runId"|"attempt">):number {
  let result:Outcome={pass:false,issues:[{code:"INVALID_PLAN"}]};
  const identity={...context,job:"gate",node:"v22.24.0",layer:"gate",staticCheck:"STATIC-TYPECHECK"};
  const valid=validIdentity(identity);
  if(valid&&scopes.length>0&&new Set(scopes.map(s=>s.scope.identity.job)).size===scopes.length&&scopes.every(s=>s.scope.identity.commit===context.commit&&s.scope.identity.runId===context.runId&&s.scope.identity.attempt===context.attempt)){
    const outcomes=scopes.map(s=>collect(s.scope,s.dir,s.jobResult,s.transport));
    result={pass:outcomes.every(x=>x.pass),issues:outcomes.flatMap(x=>x.issues)};
  }
  const projection={...(valid?{context:{commit:context.commit,runId:context.runId,attempt:context.attempt}}:{}),pass:result.pass,issues:result.issues.slice(0,100),omitted:Math.max(0,result.issues.length-100)};
  try{
    if(!lstatSync(output).isDirectory())return 1;
    writeFileSync(join(output,"gate.json"),JSON.stringify(projection,null,2)+"\n",{flag:"wx"});
    writeFileSync(join(output,"summary.md"),"# Quality Gate: "+(result.pass?"PASS":"FAIL")+"\n\n"+(valid?"Commit: "+context.commit+"\nRun: "+context.runId+" / "+context.attempt+"\n\n":"")+projection.issues.map(i=>"- "+i.code+(i.job?" ["+i.job+"]":"")+(i.id?" "+i.id:"")+(i.guarantees?.length?" ("+i.guarantees.join(", ")+")":"")).join("\n")+"\n"+(projection.omitted?"Additional issues: "+projection.omitted+"\n":""),{flag:"wx"});
    return result.pass?0:1;
  }catch{return 1;}
}
// CLI reads a trusted adapter-generated invocation, not an artifact-provided plan.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [config,output]=process.argv.slice(2);
    if(!config||!output||process.argv.length!==4)throw Error("arguments");
    const raw=JSON.parse(readFileSync(config,"utf8"));
    const scopes=raw.scopes.map((s:{scope:Omit<Scope,"manifest"|"lockfile">&{manifestPath:string;lockfilePath?:string};dir:string;jobResult:unknown;transport:unknown})=>({...s,scope:{...s.scope,manifest:readFileSync(s.scope.manifestPath),...(s.scope.lockfilePath?{lockfile:readFileSync(s.scope.lockfilePath)}:{})}}));
    process.exitCode=run(scopes,output,raw.context);
  }catch{process.exitCode=1;}
}
