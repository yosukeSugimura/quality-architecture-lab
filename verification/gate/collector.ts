// G-02: Evidence Collection。
// 1つの実行Scope（例: real-db）のArtifactを検証し、正規化した観測結果を
// G-01（decision.ts）へ渡す。
//
// 信頼の境界:
// - Trusted Context: 引数の scope（レビュー済みCheckoutのManifestと計画から ci.ts が組み立てる）、
//   jobResult（GitHub Actionsの needs.<job>.result）、transport（Artifact取得の成否）。
// - 信頼しない入力: dir 配下のArtifact。テストを実行したJob自身が書いたファイルなので、
//   「成功した」という自己申告として扱い、Trusted Contextと1つずつ照合する。
//
// 確認できないもの・形式が想定と違うものは、すべて失敗として返す（Fail-closed）。
// 成功を捏造しない。診断には固定のcodeと既知のIDだけを含める（G-03の前提）。
import {readFileSync,readdirSync,lstatSync} from "node:fs";
import {join} from "node:path";
import {decide} from "./decision.ts";
import type {Result} from "./decision.ts";

// Evidenceが属する実行の識別情報。run.json の内容と完全一致を求める。
export type Identity = {
  commit: string;
  runId: string;
  attempt: string;
  job: string;
  node: string;
  layer: string;
  staticCheck: string;
};

// 必須Case。testName はTAP上の名前、id はManifestのCase ID、
// guarantees は診断で示すGuarantee ID。
export type Case = {id:string;testName:string;guarantees:readonly string[]};

// 1つの実行Scopeについて、レビュー済みの期待内容。
export type Scope = {
  identity: Identity;
  cases: readonly Case[];
  // Artifactに同梱されるManifestのファイル名と、Checkout上の正本のbytes。
  manifestName: string;
  manifest: Buffer;
  // Reportの種類。"static" はTAPを持たないStatic専用Scope。
  report: "unit" | "integration" | "safety" | "static";
  // Nested Report（M2b/M2c）の親Suite名。親Suiteは実行の入れ物であり、必須Caseには数えない。
  parent?: string;
  // 実DBを使うScopeで必須となるRuntime / Cleanup Evidence。
  database?: {
    image: string;
    version: string;
    cleanup: string;
    physicalReplacement?: boolean;
  };
  // Safety Scopeでは、依存関係の解決結果（Lockfile）もbytes単位で照合する。
  lockfile?: Buffer;
  // static.log / static.exit を含むScopeか。
  static: boolean;
};

export type Issue = {code:string;job?:string;id?:string;guarantees?:readonly string[]};
export type Outcome = {pass:boolean;issues:Issue[]};

// 実際のEvidenceファイルはこの上限より十分小さい。異常に大きいファイルは読み込まずに失敗とする。
const MAX_FILE_BYTES=2*1024*1024;

const isSafeToken=(value:unknown):value is string=>
  typeof value==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)&&!/\s/.test(value);
const isPositiveInteger=(value:unknown)=>
  typeof value==="string"&&/^[1-9][0-9]*$/.test(value)&&!/\s/.test(value);

// Trusted Context自体の形式検証。固定Runtime（Node 22.24.0）もここで要求する。
export function validIdentity(identity:Identity):boolean {
  return /^[a-f0-9]{40}$/.test(identity.commit)&&identity.commit.length===40
    &&isPositiveInteger(identity.runId)
    &&isPositiveInteger(identity.attempt)
    &&isSafeToken(identity.job)
    &&isSafeToken(identity.layer)
    &&identity.node==="v22.24.0"
    &&identity.staticCheck==="STATIC-TYPECHECK";
}

// 通常ファイルだけを、上限サイズ以内で読む。
// lstat を使うため、symlink（別のファイルへの差し替え）は通常ファイルとして扱わない。
function readBoundedFile(dir:string,name:string):Buffer {
  const path=join(dir,name),
    stat=lstatSync(path);
  if(!stat.isFile()||stat.size>MAX_FILE_BYTES)throw Error("file");
  // stat のサイズだけに頼らず、実際に読み込んだサイズも上限と照合する。
  const content=readFileSync(path);
  if(content.length>MAX_FILE_BYTES)throw Error("size");
  return content;
}

// 不正なUTF-8は置換文字で読み替えず、例外にする（fatal: true）。
function decodeUtf8(content:Buffer):string{return new TextDecoder("utf-8",{fatal:true}).decode(content);}

// 重複のない同一の名前集合か（順序は問わない）。
function sameNameSet(actual:string[],expected:string[]):boolean{
  return actual.length===expected.length
    &&new Set(actual).size===actual.length
    &&actual.every(name=>expected.includes(name));
}

// run.json がTrusted Contextの識別情報と完全一致するか。
// キーの過不足も不一致とする（古い形式のrun.jsonを黙って受け入れない）。
function matchesIdentity(raw:unknown,want:Identity):boolean {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
  const recorded=raw as Record<string,unknown>;
  return sameNameSet(Object.keys(recorded),Object.keys(want))
    &&Object.entries(want).every(([key,value])=>recorded[key]===value);
}

// Node.js Test Runner（TAP 13）の出力のうち、このRepositoryで実際に使う形だけを読む。
// 汎用のTAP Parserではない。対応するのは次の2形式:
// - Flat: 必須Caseがトップレベルに並ぶ（unit / port / safety / gate）。
// - Nested: 親Suite（scope.parent）の下に4スペース字下げで必須Caseが並ぶ（real-db / db-failure）。
// 想定外の行・順序はすべて例外にする。Diagnostic YAMLの中身は結果として解釈しない。
function parseTapReport(reportText:string,scope:Scope):Result[] {
  const lines=reportText.replace(/\r\n/g,"\n").split("\n");

  // ヘッダーはちょうど1回。前に許すのは npm run が出力する2行の前置きだけ。
  const headerIndex=lines.indexOf("TAP version 13");
  if(headerIndex<0||lines.filter(candidate=>candidate==="TAP version 13").length!==1)throw Error("tap");
  const preamble=lines.slice(0,headerIndex).filter(Boolean);
  if(preamble.length!==0&&(
    preamble.length!==2
    ||!/^> quality-architecture-lab@[^ ]+ test:[a-z:-]+$/.test(preamble[0])
    ||!/^> node --experimental-strip-types --test --test-reporter=tap [A-Za-z0-9/_. -]+$/.test(preamble[1])
  ))throw Error("preamble");

  const caseIdByTestName=new Map(scope.cases.map(item=>[item.testName,item.id]));
  const results:Result[]=[];
  const totals=new Map<string,number>();      // 末尾の "# tests N" などの集計行
  const diagnostics=new Set<string>();        // 結果以外の "# ..." 行（Runtime / Cleanup Evidence）

  // パーサーの状態。
  let rootPlanSeen=false,      // ルートの plan（"1..N"）を読んだ。以降は集計行だけを許す。
    childPlanSeen=false,       // Nested: 親Suite内の plan（"    1..N"）を読んだ。
    parentPassed=false,        // Nested: 親Suiteの "ok 1 - <parent>" を読んだ。
    parentStarted=false,       // Nested: "# Subtest: <parent>" を読んだ。
    inYamlBlock=false,         // 結果行の直後の Diagnostic YAML（--- から ...）の中にいる。
    yamlIndent="",
    pendingSubtest:string|undefined,  // 直前の "# Subtest: <name>"。次の結果行の名前と一致が必要。
    afterResult=false,         // 直前の行が結果行（YAMLブロックを開始してよい）。
    lastResultIndent="";
  const caseIndent=scope.parent?"    ":"";

  for(const line of lines.slice(headerIndex+1)){
    // 状態: Diagnostic YAMLの中。終端 "..." まで、結果として解釈せず読み飛ばす。
    // ただし YAML に偽装した結果行・plan・Bail out が紛れ込んでいれば拒否する。
    if(inYamlBlock){
      if(line===yamlIndent+"..."){inYamlBlock=false;continue;}
      if(!line.startsWith(yamlIndent))throw Error("yaml indentation");
      const field=line.slice(yamlIndent.length);
      // Node TAP は Diagnostic のキーを開始記号と同じ字下げで出力する。
      // それより深い行は値の続きとして扱い、TAPの結果とは見なさない。
      if(!/^(?:[A-Za-z_][A-Za-z0-9_-]*:| +\S| *$)/.test(field))throw Error("yaml field");
      if(/^ *(?:---|\.\.\.|(?:not ok|ok)\b|Bail out!|\d+\.\.\d+)/.test(field))throw Error("yaml structure");
      continue;
    }

    // YAMLブロックの開始。結果行の直後で、その結果より2スペース深い場合だけ許す。
    const yamlStart=/^( +)---$/.exec(line);
    if(yamlStart){
      if(!afterResult||yamlStart[1]!==lastResultIndent+"  ")throw Error("yaml");
      inYamlBlock=true;yamlIndent=yamlStart[1];afterResult=false;
      continue;
    }
    if(!line)continue;
    afterResult=false;

    // Flat: トップレベルの "# Subtest:" は、次に来る結果行の名前を予告する。
    if(!scope.parent&&line.startsWith("# Subtest: ")){
      if(rootPlanSeen||pendingSubtest)throw Error("subtest");
      pendingSubtest=line.slice(11);
      continue;
    }

    // トップレベルのコメント行: 集計行、Nestedの親Suite開始、またはDiagnostic。
    if(line.startsWith("# ")){
      const summaryLine=/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ([0-9]+(?:\.[0-9]+)?)$/.exec(line);
      if(summaryLine){
        // 集計行はルートの plan の後に、各項目1回だけ。値の照合はループの後で行う。
        if(!rootPlanSeen||totals.has(summaryLine[1]))throw Error("totals");
        totals.set(summaryLine[1],Number(summaryLine[2]));
      }
      else if(scope.parent&&line==="# Subtest: "+scope.parent&&!parentStarted&&!rootPlanSeen){
        parentStarted=true;pendingSubtest=undefined;
      }
      else {
        // 予約語に似た行や plan 後のコメントを Diagnostic として受け入れない。
        if(rootPlanSeen||/^# (Subtest:|tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(line))throw Error("comment");
        diagnostics.add(line.slice(2));
      }
      continue;
    }

    // Nested: 親Suiteの結果。全Caseと子 plan の後でなければならない。
    // "not ok 1 - <parent>" はどの分岐にも一致せず、子 plan 後の順序検証（"order"）で拒否される。
    if(scope.parent&&line==="ok 1 - "+scope.parent){
      if(!parentStarted||!childPlanSeen||parentPassed||rootPlanSeen)throw Error("parent");
      parentPassed=true;pendingSubtest=undefined;afterResult=true;lastResultIndent="";
      continue;
    }

    // ルートの plan。Flatは必須Case数、Nestedは親Suite 1件。
    if(line==="1.."+(scope.parent?1:scope.cases.length)){
      if(pendingSubtest||rootPlanSeen||(scope.parent?!parentPassed:results.length!==scope.cases.length))throw Error("plan");
      rootPlanSeen=true;pendingSubtest=undefined;
      continue;
    }

    // Nested: 親Suite内の plan。必須Caseをすべて読んだ後でなければならない。
    if(scope.parent&&line==="    1.."+scope.cases.length){
      if(pendingSubtest||!parentStarted||childPlanSeen||results.length!==scope.cases.length)throw Error("child plan");
      childPlanSeen=true;pendingSubtest=undefined;
      continue;
    }

    // Nested: 親Suite内のDiagnostic（例: Cleanup完了の記録）。
    if(scope.parent&&line.startsWith("    # ")&&!line.startsWith("    # Subtest: ")){
      if(!parentStarted||parentPassed||rootPlanSeen)throw Error("parent diagnostic");
      diagnostics.add(line.slice(6));
      continue;
    }

    // ここから先は必須Caseの行だけ。plan の後にCaseが現れたら順序違反。
    if(rootPlanSeen||childPlanSeen)throw Error("order");

    if(line.startsWith(caseIndent+"# Subtest: ")){
      if(scope.parent&&!parentStarted)throw Error("parent start");
      if(pendingSubtest)throw Error("subtest");
      pendingSubtest=line.slice(caseIndent.length+11);
      continue;
    }

    // 必須Caseの結果行。字下げ・連番・直前の "# Subtest:" との一致・Manifest上の名前を確認する。
    // "# SKIP" / "# TODO" 付きの行は名前が一致しないため、ここで拒否される。
    const resultLine=/^( *)(not ok|ok) ([1-9][0-9]*) - (.+)$/.exec(line);
    if(!resultLine
      ||resultLine[1]!==caseIndent
      ||(scope.parent&&!parentStarted)
      ||Number(resultLine[3])!==results.length+1
      ||resultLine[4]!==pendingSubtest
      ||!caseIdByTestName.has(resultLine[4])
    )throw Error("result");
    results.push({id:caseIdByTestName.get(resultLine[4])!,status:resultLine[2]==="ok"?"pass":"fail"});
    pendingSubtest=undefined;afterResult=true;lastResultIndent=caseIndent;
  }

  // 終了状態と集計の照合。集計の数値だけを信用せず、上で数えた結果と突き合わせる。
  // Nestedでは親Suiteも1件のtestとして集計されるため、期待数に1を足す。
  const expectedTests=scope.cases.length+(scope.parent?1:0);
  if(inYamlBlock
    ||!rootPlanSeen
    ||pendingSubtest
    ||scope.parent&&!parentPassed
    ||totals.get("tests")!==expectedTests
    ||totals.get("pass")!==expectedTests
    ||totals.get("suites")!==0
    ||!Number.isFinite(totals.get("duration_ms"))
    ||["fail","cancelled","skipped","todo"].some(key=>totals.get(key)!==0)
  )throw Error("summary");

  // 実DB Scopeでは、DB Runtime と Cleanup の記録がReport内に必要。
  // Cleanup の記録がない実行は、隔離環境を後始末できた証拠がないため受け入れない。
  if(scope.database&&(
    !diagnostics.has("PostgreSQL server_version_num="+scope.database.version)
    ||!diagnostics.has(scope.database.cleanup)
    ||(scope.database.physicalReplacement&&!diagnostics.has("M0 real physical replacement verified"))
  ))throw Error("runtime diagnostic");
  return results;
}

export function collect(scope:Scope,dir:string,jobResult:unknown,transport:unknown):Outcome {
  const issues:Issue[]=[];
  // 識別情報が妥当な場合に限り、診断にJob名を含める。
  const fail=(code:string):Outcome=>({pass:false,issues:[{code,...(validIdentity(scope.identity)?{job:scope.identity.job}:{})}]});

  // 1. Trusted Context（計画）自体の検証。計画が壊れていれば、Artifactを見る前に失敗とする。
  if(!validIdentity(scope.identity)
    ||!["unit","integration","safety","static"].includes(scope.report)
    ||!isSafeToken(scope.manifestName.replace(/\.json$/,""))
    ||!scope.manifestName.endsWith(".json")
    ||!scope.cases.length
    ||scope.cases.some(item=>!isSafeToken(item.id)||!item.testName.startsWith(item.id+" ")||item.guarantees.some(guarantee=>!isSafeToken(guarantee)))
    ||new Set(scope.cases.map(item=>item.id)).size!==scope.cases.length
    ||new Set(scope.cases.map(item=>item.testName)).size!==scope.cases.length
  )return fail("INVALID_PLAN");

  // 2. Artifactとは独立した情報。Jobが成功しなかった、またはArtifactを取得できなかった場合は、
  //    Artifactの内容がどれほど「成功」に見えても判定に進まない。
  if(jobResult!=="success")return fail("JOB_NOT_SUCCESS");
  if(transport!==true)return fail("TRANSPORT_FAILED");

  // 3. Scopeごとに必要なファイル集合。過不足のどちらも拒否する。
  const files=[
    scope.manifestName,
    "run.json",
    ...(scope.report==="static"?[]:[scope.report+".tap",scope.report+".exit"]),
    ...(scope.static?["static.log","static.exit"]:[]),
    ...(scope.database?["postgres-image.txt","image-digests.json"]:[]),
    ...(scope.lockfile?["package-lock.json"]:[]),
  ];
  try {
    if(!lstatSync(dir).isDirectory()||!sameNameSet(readdirSync(dir),files))return fail("FILE_SET");

    // 4. 実行時に使われたManifestが、レビュー済みCheckoutの正本とbytes単位で一致するか。
    if(!readBoundedFile(dir,scope.manifestName).equals(scope.manifest))return fail("MANIFEST_MISMATCH");

    // 5. このArtifactが当該 Commit / Run / Attempt / Job のものか。古い実行のEvidenceを再利用させない。
    if(!matchesIdentity(JSON.parse(decodeUtf8(readBoundedFile(dir,"run.json"))),scope.identity))return fail("IDENTITY_MISMATCH");

    // 6. Runnerの終了コード。Reportの内容とは独立に確認する（Reportが成功に見えてもRunnerが失敗していれば不合格）。
    if(scope.report!=="static"&&!["0","0\n"].includes(decodeUtf8(readBoundedFile(dir,scope.report+".exit"))))return fail("RUNNER_EXIT");
    if(scope.static&&(
      !["0","0\n"].includes(decodeUtf8(readBoundedFile(dir,"static.exit")))
      ||!decodeUtf8(readBoundedFile(dir,"static.log")).split(/\r?\n/).includes("> tsc --noEmit")
    ))return fail("STATIC_FAILED");
    if(scope.lockfile&&!readBoundedFile(dir,"package-lock.json").equals(scope.lockfile))return fail("LOCKFILE_MISMATCH");

    // 7. 実DB Scope: digest固定のPostgreSQL Imageが実際に使われたか。
    if(scope.database){
      const image=decodeUtf8(readBoundedFile(dir,"postgres-image.txt")).trim();
      const digests:unknown=JSON.parse(decodeUtf8(readBoundedFile(dir,"image-digests.json")));
      if(!/^postgres:16\.16@sha256:[a-f0-9]{64}$/.test(scope.database.image)
        ||scope.database.image.length!=="postgres:16.16@sha256:".length+64
        ||image!==scope.database.image
        ||!Array.isArray(digests)
        ||!digests.some(digest=>typeof digest==="string"&&digest.endsWith("@"+scope.database!.image.split("@")[1]))
      )return fail("RUNTIME_MISMATCH");
    }

    // 8. Static専用Scope: TAPを持たず、typecheck（STATIC-TYPECHECK）1件だけを保証する。
    if(scope.report==="static")return scope.static&&scope.cases.length===1&&scope.cases[0].id==="STATIC-TYPECHECK"?{pass:true,issues:[]}:fail("INVALID_PLAN");

    // 9. TAP Reportを観測結果へ正規化し、合否はG-01に委ねる。
    //    Reportの形式異常は、どの行が原因でも INVALID_REPORT の1種類に丸める（Raw内容を診断に出さない）。
    let observed:Result[];
    try{observed=parseTapReport(decodeUtf8(readBoundedFile(dir,scope.report+".tap")),scope);}catch{return fail("INVALID_REPORT");}
    const result=decide(scope.cases.map(item=>item.id),observed);
    for(const reason of result.reasons){
      // 既知のCaseであれば、診断にCase IDとGuarantee IDを付ける。
      const matchedCase=scope.cases.find(candidate=>candidate.id===reason.id);
      issues.push({code:reason.code,job:scope.identity.job,...(matchedCase?{id:matchedCase.id,guarantees:matchedCase.guarantees}:{})});
    }
    return {pass:result.pass,issues};
  }catch{
    // 読み取り・解析中の想定外の例外も、Evidenceを確認できなかったものとして失敗にする。
    return fail("INVALID_EVIDENCE");
  }
}
