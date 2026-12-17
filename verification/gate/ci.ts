// CI Adapter: GitHub Actions の実行Contextを Quality Gate（cli.ts / collector.ts）へ接続する。
//
// 判定対象（どのScopeに、どの必須Caseがあるか）を決めるのは、レビュー済みCheckout上の
// scopes.json と3つのManifestだけ。Artifactの中身でJobやCaseを選ばない。
// Artifactは検証対象のJob自身が書くため、そこから期待集合を作ると「実行したものだけを期待する」
// 自己申告の判定になってしまう。
//
// 2つのモード:
// - prepare（Producer）: 各検証Jobがテスト実行の前に呼ぶ。Manifest・識別情報（run.json）・
//   Lockfileを、テストとは無関係な信頼済みContext（GITHUB_* 環境変数とCheckout）から書く。
// - gate（Consumer）: 最終Jobが呼ぶ。needs.<job>.result とArtifact取得結果を、
//   Artifactとは独立した情報として collector に渡す。
import {readFileSync,mkdirSync,writeFileSync,readdirSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {run} from "./cli.ts";
import type {Scope,Case} from "./collector.ts";
import {postgresImage} from "../../src/infrastructure/lab-db.ts";

// scopes.json の1エントリ（1つの検証Job）。
type Plan={
  job: string;
  layer: string;
  manifestName: string;
  count: number;
  report: Scope["report"];
  command: string;
  parent?: string;
  cleanup?: string;
  lockfile?: boolean;
  physicalReplacement?: boolean;
};
// Manifest の1エントリ（Case または Static check）。
type Entry=Case&{required:boolean;layer?:string};

const plans:Plan[]=JSON.parse(readFileSync("verification/gate/scopes.json","utf8"));
const env=process.env;
// 実行Context。GitHub Actions が設定する値で、Artifactからは読まない。
const context={commit:env.GITHUB_SHA??"",runId:env.GITHUB_RUN_ID??"",attempt:env.GITHUB_RUN_ATTEMPT??""};
const manifests=["required-cases.json","required-safety-cases.json","required-gate-cases.json"];

function identityFor(plan:Plan){return {...context,job:plan.job,node:process.version,layer:plan.layer,staticCheck:"STATIC-TYPECHECK"};}

// レビュー済みの計画とManifestから、8つのScopeを組み立てる。
// 不整合（必須でないエントリ、ID重複、件数違い、どのScopeにも属さないCase）があれば例外にする。
function buildScopes(){
  const requiredIds=new Set<string>();
  const assignedIds=new Set<string>();
  const sources=new Map(manifests.map(name=>{
    const bytes=readFileSync(join("verification",name));
    const parsed=JSON.parse(bytes.toString("utf8"));
    const entries:Entry[]=[...(parsed.cases??[]),...(parsed.checks??[])];
    for(const entry of entries){
      if(entry.required!==true||requiredIds.has(entry.id))throw Error("manifest");
      requiredIds.add(entry.id);
    }
    return [name,{bytes,entries}] as const;
  }));

  // すべての必須エントリが、8つのScopeのどれか1つだけに属すること。
  // 合計件数は scopes.json の count の和と一致しなければならない。
  if(plans.length!==8
    ||new Set(plans.map(plan=>plan.job)).size!==8
    ||requiredIds.size!==plans.reduce((total,plan)=>total+plan.count,0)
  )throw Error("plan");

  const result=plans.map(plan=>{
    const source=sources.get(plan.manifestName);
    if(!source)throw Error("manifest");
    // Safety Manifest はlayerを持たないため、ファイル単位で1つのScopeに割り当てる。
    const entries=source.entries.filter(entry=>plan.manifestName==="required-safety-cases.json"||entry.layer===plan.layer);
    if(entries.length!==plan.count)throw Error("count");
    const cases=entries.map(entry=>{
      // 同じCaseが2つのScopeに割り当てられると、片方の結果で保証が二重に数えられる。
      if(assignedIds.has(entry.id))throw Error("duplicate");
      assignedIds.add(entry.id);
      return {id:entry.id,testName:plan.report==="static"?entry.id+" typecheck":entry.testName,guarantees:entry.guarantees??[]};
    });
    const scope:Scope={
      identity:identityFor(plan),
      cases,
      manifestName:plan.manifestName,
      manifest:source.bytes,
      report:plan.report,
      static:plan.report==="static",
      ...(plan.parent?{parent:plan.parent}:{}),
      // 実DB Scopeでは、アプリケーションが使うdigest固定Imageを期待値にする。
      ...(plan.cleanup?{database:{image:postgresImage,version:"160016",cleanup:plan.cleanup,physicalReplacement:plan.physicalReplacement}}:{}),
      ...(plan.lockfile?{lockfile:readFileSync("package-lock.json")}:{}),
    };
    return scope;
  });
  if(assignedIds.size!==requiredIds.size)throw Error("coverage");
  return result;
}

try{
  const [mode,dir]=process.argv.slice(2);
  if(!dir||process.version!=="v22.24.0")throw Error("runtime");
  const selected=buildScopes();

  if(mode==="prepare"){
    // Producer: このJob（GITHUB_JOB）のScopeについて、テスト実行前に識別情報を記録する。
    // flag "wx" で既存ファイルを上書きしない。
    const scope=selected.find(candidate=>candidate.identity.job===env.GITHUB_JOB);
    if(!scope)throw Error("job");
    mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,scope.manifestName),scope.manifest,{flag:"wx"});
    writeFileSync(join(dir,"run.json"),JSON.stringify(scope.identity,null,2)+"\n",{flag:"wx"});
    if(scope.lockfile)writeFileSync(join(dir,"package-lock.json"),scope.lockfile,{flag:"wx"});
  }else if(mode==="gate"){
    // Consumer 1: needs.<job>.result。GitHub Actions が記録した各Jobの実際の結果で、
    // Artifactとは独立している。8 Job ちょうどでなければ、全Scopeを JOB_NOT_SUCCESS とする（I06-27）。
    const needs=JSON.parse(env.GATE_NEEDS??"{}");
    const expectedJobs=selected.map(candidate=>candidate.identity.job);
    const needsComplete=Object.keys(needs).length===expectedJobs.length&&expectedJobs.every(job=>Object.hasOwn(needs,job));
    const output=env.GATE_OUTPUT;
    if(!output)throw Error("output");

    // Consumer 2: 当該 Run / Attempt のArtifactディレクトリが過不足なく揃っているか（I06-28）。
    // 名前にAttemptを含めるため、一部Jobだけを再実行した場合は旧Attemptの分が一致せず失敗になる。
    const expectedDirNames=expectedJobs.map(job=>"evidence-"+job+"-"+context.runId+"-"+context.attempt);
    let exactScopeSet=false;
    try {
      const entries=readdirSync(dir);
      exactScopeSet=lstatSync(dir).isDirectory()
        &&entries.length===expectedDirNames.length
        &&expectedDirNames.every(name=>entries.includes(name)&&lstatSync(join(dir,name)).isDirectory());
    }catch{/* 取得できない・読めないArtifactは、Transportの失敗として扱う。 */}

    process.exitCode=run(selected.map(scope=>({
      scope,
      dir:join(dir,"evidence-"+scope.identity.job+"-"+context.runId+"-"+context.attempt),
      jobResult:needsComplete?needs[scope.identity.job]?.result:undefined,
      transport:env.GATE_TRANSPORT==="success"&&exactScopeSet,
    })),output,context);
  }else throw Error("mode");
}catch{
  // 計画の不整合・Runtime違い・引数不足など。理由は出力せず、固定の文字列だけを残して失敗する。
  console.error("QUALITY_GATE_ADAPTER_FAILED");
  process.exitCode=1;
}
