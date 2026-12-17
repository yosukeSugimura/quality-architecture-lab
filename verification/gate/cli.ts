// G-03: Diagnostic Projection。
// 全Scopeの収集結果（collector.ts）を1つの合否にまとめ、安全な診断を書き出す。
// - gate.json : 機械可読な判定（Artifact gate-decision として保存される）
// - summary.md: 人間向けの要約（GitHub Actionsの Step Summary に表示される）
// 出力に含めるのは、固定のReason Code、Job名、既知のCase ID / Guarantee ID、
// 検証済みの Commit / Run / Attempt だけ。Raw Report・例外メッセージ・任意のテスト名は
// 秘密情報やSQLを含み得るため出力しない（I06-22）。
//
// Exit Code は 合格=0 / それ以外=1。CIの最終判定はこのExit Codeに依存するため、
// 判定・収集・診断の書き出しのどこで失敗しても 1 を返す。
import {readFileSync,writeFileSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {collect,validIdentity} from "./collector.ts";
import type {Scope,Outcome,Identity} from "./collector.ts";

// Trusted Context（Scope計画・needs・Artifact取得結果）は呼び出し側の ci.ts が用意する。
// このファイルはArtifactの中身から判定対象を選ばない。
export function run(scopes:readonly {scope:Scope;dir:string;jobResult:unknown;transport:unknown}[],output:string,context:Pick<Identity,"commit"|"runId"|"attempt">):number {
  // 初期状態はFAIL。以降の前提確認をすべて通過した場合だけ、収集結果で置き換える。
  let result:Outcome={pass:false,issues:[{code:"INVALID_PLAN"}]};
  const identity={...context,job:"gate",node:"v22.24.0",layer:"gate",staticCheck:"STATIC-TYPECHECK"};
  const valid=validIdentity(identity);

  // 前提: 実行Contextが妥当で、Scopeが1件以上あり、Job名が重複せず、
  // すべてのScopeが同じ Commit / Run / Attempt を対象にしている。
  if(valid
    &&scopes.length>0
    &&new Set(scopes.map(entry=>entry.scope.identity.job)).size===scopes.length
    &&scopes.every(entry=>entry.scope.identity.commit===context.commit
      &&entry.scope.identity.runId===context.runId
      &&entry.scope.identity.attempt===context.attempt)
  ){
    const outcomes=scopes.map(entry=>collect(entry.scope,entry.dir,entry.jobResult,entry.transport));
    result={pass:outcomes.every(outcome=>outcome.pass),issues:outcomes.flatMap(outcome=>outcome.issues)};
  }

  // 診断は最大100件に制限し、超過分は件数だけを残す（出力サイズを有界にする）。
  // 実行Contextは検証済みの場合だけ含める。
  const projection={
    ...(valid?{context:{commit:context.commit,runId:context.runId,attempt:context.attempt}}:{}),
    pass:result.pass,
    issues:result.issues.slice(0,100),
    omitted:Math.max(0,result.issues.length-100),
  };
  try{
    if(!lstatSync(output).isDirectory())return 1;
    // flag "wx": 既存ファイルを上書きしない。前回の出力が残っていれば失敗として扱う（I06-24）。
    writeFileSync(join(output,"gate.json"),JSON.stringify(projection,null,2)+"\n",{flag:"wx"});
    writeFileSync(
      join(output,"summary.md"),
      "# Quality Gate: "+(result.pass?"PASS":"FAIL")+"\n\n"
        +(valid?"Commit: "+context.commit+"\nRun: "+context.runId+" / "+context.attempt+"\n\n":"")
        +projection.issues.map(issue=>"- "+issue.code
          +(issue.job?" ["+issue.job+"]":"")
          +(issue.id?" "+issue.id:"")
          +(issue.guarantees?.length?" ("+issue.guarantees.join(", ")+")":"")
        ).join("\n")+"\n"
        +(projection.omitted?"Additional issues: "+projection.omitted+"\n":""),
      {flag:"wx"},
    );
    return result.pass?0:1;
  }catch{
    // 診断を保存できなければ、合否にかかわらず失敗とする（判定の記録がない合格を作らない）。
    return 1;
  }
}

// 直接実行された場合のCLI入口。I-06 の Integration Test がサブプロセスとして起動する。
// 引数の設定ファイルは呼び出し側が生成した信頼済みの入力であり、Artifact由来の計画ではない。
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [config,output]=process.argv.slice(2);
    if(!config||!output||process.argv.length!==4)throw Error("arguments");
    const raw=JSON.parse(readFileSync(config,"utf8"));
    // Manifest / Lockfile はパスで受け取り、bytesを読み込んで Scope に渡す。
    const scopes=raw.scopes.map((entry:{scope:Omit<Scope,"manifest"|"lockfile">&{manifestPath:string;lockfilePath?:string};dir:string;jobResult:unknown;transport:unknown})=>({
      ...entry,
      scope:{
        ...entry.scope,
        manifest:readFileSync(entry.scope.manifestPath),
        ...(entry.scope.lockfilePath?{lockfile:readFileSync(entry.scope.lockfilePath)}:{}),
      },
    }));
    process.exitCode=run(scopes,output,raw.context);
  }catch{process.exitCode=1;}
}
