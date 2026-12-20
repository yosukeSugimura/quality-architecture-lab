// Report Artifact の保存結果を Job Summary に追記する（quality-gate Job の「Publish report location」step）。
//
// Report の summary.md は Artifact を保存する前に作られるため、保存できたかどうかを書けない。
// そこで保存stepの後にこのCLIを実行し、保存結果だけを1行で追記する。
// - 保存できた場合だけ、upload-artifact の出力（artifact-url）にリンクする。追加の権限は使わない。
// - 保存できなかった場合は、取得できるかのように書かない。
// 入力は環境変数（REPORT_ARTIFACT_OUTCOME / REPORT_ARTIFACT_URL / REPORT_ARTIFACT_NAME / GITHUB_*）。
// 出力は標準出力のMarkdown。workflow側で $GITHUB_STEP_SUMMARY に追記する。
import {renderArtifactNotice} from "./markdown.ts";

const env = process.env;
const repository = env.GITHUB_REPOSITORY ?? "";
const runId = env.GITHUB_RUN_ID ?? "";
const name = env.REPORT_ARTIFACT_NAME ?? "";
if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repository) || !/^[1-9][0-9]*$/.test(runId) || !/^quality-report-[0-9]+-[0-9]+$/.test(name)) {
  console.error("REPORT_ARTIFACT_NOTICE_FAILED");
  process.exitCode = 1;
} else {
  process.stdout.write(renderArtifactNotice({
    outcome: env.REPORT_ARTIFACT_OUTCOME ?? "",
    url: env.REPORT_ARTIFACT_URL,
    name,
    repository,
    runId,
  }));
}
