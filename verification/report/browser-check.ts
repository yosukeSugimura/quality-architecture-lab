// Dashboard Browser Check（ローカル実行専用。必須Gateには含めない）。
//
// HTML Dashboard の振る舞いのうち、実ブラウザでなければ確認できないものだけを確認する:
// - Content-Security-Policy の下で、固定スクリプトが実際に動く（ハッシュの不一致で止まらない）
// - 検索・状態による絞り込み・問題のあるScopeだけの表示
// - キーボード操作（Skip link、<details> の開閉）
// - モバイル幅でページ全体が横にはみ出さない
// - Desktop / Mobile のスクリーンショット（Evidence）
// 件数・Escape・状態の意味は U-03 / I-07 で保証済みのため、ここでは繰り返さない。
//
// 依存を増やさないため、ローカルのChromeを DevTools Protocol（Node 22 の WebSocket）で直接操作する。
// 使い方: node --experimental-strip-types verification/report/browser-check.ts <dashboard-dir> <screenshot-dir>
//   CHROME_PATH で Chrome の場所を指定できる（既定は macOS の Google Chrome）。
import {spawn} from "node:child_process";
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";

type Message = {id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: unknown};

async function launch(chromePath: string) {
  const profile = mkdtempSync(join(tmpdir(), "dashboard-check-"));
  const chrome = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
  ], {stdio: ["ignore", "ignore", "pipe"]});
  const endpoint = await new Promise<string>((resolveEndpoint, reject) => {
    let buffer = "";
    chrome.stderr.on("data", chunk => {
      buffer += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer);
      if (match) resolveEndpoint(match[1]);
    });
    chrome.on("exit", () => reject(Error("chrome exited")));
  });
  const close = () => {
    chrome.kill();
    rmSync(profile, {recursive: true, force: true});
  };
  return {endpoint, close};
}

async function connect(browserEndpoint: string) {
  const browser = new WebSocket(browserEndpoint);
  await new Promise(resolveOpen => browser.addEventListener("open", resolveOpen, {once: true}));
  let nextId = 0;
  const pending = new Map<number, (message: Message) => void>();
  const events: Message[] = [];
  browser.addEventListener("message", event => {
    const message: Message & {sessionId?: string} = JSON.parse(String(event.data));
    if (message.id !== undefined && pending.has(message.id)) pending.get(message.id)!(message);
    else events.push(message);
  });
  let sessionId: string | undefined;
  const send = (method: string, params: Record<string, unknown> = {}) => new Promise<Record<string, unknown>>((resolveSend, reject) => {
    const id = ++nextId;
    pending.set(id, message => message.error ? reject(Error(JSON.stringify(message.error))) : resolveSend(message.result ?? {}));
    browser.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
  });
  const target = await send("Target.createTarget", {url: "about:blank"});
  const attached = await send("Target.attachToTarget", {targetId: target.targetId, flatten: true});
  sessionId = attached.sessionId as string;
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  // headless ではページにフォーカスがないため、キーボード操作を受け取れるようにする。
  await send("Emulation.setFocusEmulationEnabled", {enabled: true});
  return {send, events, close: () => browser.close()};
}

export async function checkDashboards(dashboardDirectory: string, screenshotDirectory: string, chromePath: string) {
  const {endpoint, close} = await launch(chromePath);
  const page = await connect(endpoint);
  const results: {page: string; check: string; ok: boolean; detail?: string}[] = [];
  const evaluate = async (expression: string) =>
    (await page.send("Runtime.evaluate", {expression, returnByValue: true})).result as {value: unknown};
  const record = (pageName: string, check: string, ok: boolean, detail?: string) => results.push({page: pageName, check, ok, ...(detail ? {detail} : {})});
  const viewport = (width: number, height: number, mobile: boolean) =>
    page.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: mobile ? 2 : 1, mobile});
  const open = async (name: string) => {
    page.events.length = 0;
    await page.send("Page.navigate", {url: pathToFileURL(resolve(dashboardDirectory, name + ".html")).href});
    await new Promise(resolveWait => setTimeout(resolveWait, 600));
  };
  const key = async (keyName: string, code: string, keyCode: number) => {
    const text = keyName === "Enter" ? "\r" : undefined;
    await page.send("Input.dispatchKeyEvent", {type: text ? "keyDown" : "rawKeyDown", key: keyName, code, windowsVirtualKeyCode: keyCode, ...(text ? {text} : {})});
    await page.send("Input.dispatchKeyEvent", {type: "keyUp", key: keyName, code, windowsVirtualKeyCode: keyCode});
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  };
  const screenshot = async (name: string, fullPage = true) => {
    const shot = await page.send("Page.captureScreenshot", {format: "png", captureBeyondViewport: fullPage});
    writeFileSync(join(screenshotDirectory, name + ".png"), Buffer.from(shot.data as string, "base64"));
  };
  mkdirSync(screenshotDirectory, {recursive: true});

  try {
    for (const name of ["pass", "fail-static-skip", "fail-test-assertions", "fail-artifact-missing"]) {
      await viewport(1280, 900, false);
      // 最初の画面（人間が最初に見る範囲）を Light / Dark の両方で残す。
      for (const scheme of ["light", "dark"]) {
        await page.send("Emulation.setEmulatedMedia", {features: [{name: "prefers-color-scheme", value: scheme}]});
        await open(name);
        await screenshot(name + "-desktop-first-screen-" + scheme, false);
      }
      await page.send("Emulation.setEmulatedMedia", {features: [{name: "prefers-color-scheme", value: "light"}]});
      await open(name);
      // 1. CSPの下でスクリプトが動き、検索で件数表示が更新される。
      const total = (await evaluate("document.querySelectorAll('#case-table tbody tr').length")).value as number;
      await evaluate("document.getElementById('case-search').focus()");
      await page.send("Input.insertText", {text: "U01-01"});
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
      const shown = (await evaluate("[...document.querySelectorAll('#case-table tbody tr')].filter(r => !r.hidden).length")).value as number;
      const countText = (await evaluate("document.getElementById('case-count').textContent")).value as string;
      record(name, "search filters rows under CSP", shown === 1 && countText === "1 件を表示" && total > 1, shown + " / " + total + " " + countText);
      // 2. 状態の絞り込み（未確認）。
      await evaluate("document.getElementById('case-search').value=''; const s=document.getElementById('case-state'); s.value='unverified'; s.dispatchEvent(new Event('change'))");
      const unverifiedShown = (await evaluate("[...document.querySelectorAll('#case-table tbody tr')].filter(r => !r.hidden).length")).value as number;
      const unverifiedExpected = (await evaluate("document.querySelectorAll('#case-table tbody tr[data-verified=false]').length")).value as number;
      record(name, "state filter shows only unverified rows", unverifiedShown === unverifiedExpected, String(unverifiedShown));
      await evaluate("const s=document.getElementById('case-state'); s.value=''; s.dispatchEvent(new Event('change'))");
      // 3. 問題のあるScopeだけを表示。
      await evaluate("const c=document.getElementById('scope-problem-only'); c.checked=true; c.dispatchEvent(new Event('change'))");
      const visibleScopes = (await evaluate("[...document.querySelectorAll('#scope-list details.scope')].filter(d => !d.hidden).length")).value as number;
      const problemScopes = (await evaluate("document.querySelectorAll('#scope-list details.scope[data-problem=true]').length")).value as number;
      record(name, "problem-only scope filter", visibleScopes === problemScopes, visibleScopes + " visible");
      await evaluate("const c=document.getElementById('scope-problem-only'); c.checked=false; c.dispatchEvent(new Event('change'))");
      // 4. キーボード: 読み込み直後の最初のTabでSkip linkにフォーカスし、Enterで本文へ移動する。
      await open(name);
      await key("Tab", "Tab", 9);
      const firstFocus = (await evaluate("document.activeElement.className")).value as string;
      await key("Enter", "Enter", 13);
      const hash = (await evaluate("location.hash")).value as string;
      record(name, "keyboard skip link", firstFocus === "skip" && hash === "#main", firstFocus + " " + hash);
      // 5. キーボード: <details> の summary を Enter で開閉できる。
      await evaluate("document.querySelector('#scope-list details.scope summary').focus()");
      const focused = (await evaluate("document.activeElement.tagName")).value as string;
      const before = (await evaluate("document.querySelector('#scope-list details.scope').open")).value as boolean;
      await key("Enter", "Enter", 13);
      const after = (await evaluate("document.querySelector('#scope-list details.scope').open")).value as boolean;
      record(name, "keyboard toggles details", focused === "SUMMARY" && before !== after, focused + " " + before + "→" + after);
      // 6. エラー・CSP違反がない。
      const errors = page.events.filter(event =>
        event.method === "Runtime.exceptionThrown"
        || (event.method === "Log.entryAdded" && (event.params?.entry as {level?: string})?.level === "error"));
      record(name, "no script errors or CSP violations", errors.length === 0, errors.length ? JSON.stringify(errors[0]).slice(0, 200) : undefined);
      await screenshot(name + "-desktop");
      // 主要セクションごとのスクリーンショット（UI Review用）。
      for (const section of ["failure-title", "matrix-title", "dist-title", "history-title"]) {
        const rect = (await evaluate("(() => { const r = document.getElementById('" + section + "').closest('section').getBoundingClientRect();"
          + " return {x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: Math.min(r.height, 2400)}; })()")).value as Record<string, number>;
        const shot = await page.send("Page.captureScreenshot", {format: "png", captureBeyondViewport: true, clip: {...rect, scale: 1}});
        writeFileSync(join(screenshotDirectory, name + "-section-" + section.replace("-title", "") + ".png"), Buffer.from(shot.data as string, "base64"));
      }

      // 7. モバイル幅: ページ全体が横にはみ出さない（表は各自の枠内でスクロールする）。
      await viewport(390, 844, true);
      await open(name);
      await screenshot(name + "-mobile-first-screen", false);
      const overflow = (await evaluate("document.documentElement.scrollWidth - window.innerWidth")).value as number;
      record(name, "mobile has no page-level horizontal overflow", overflow <= 0, String(overflow));
      await screenshot(name + "-mobile");
    }
  } finally {
    page.close();
    close();
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dashboards, screenshots] = process.argv.slice(2);
  const chromePath = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const results = await checkDashboards(dashboards, screenshots, chromePath);
  for (const result of results) console.log((result.ok ? "ok    " : "NOT OK") + "  " + result.page.padEnd(22) + result.check + (result.detail ? "  (" + result.detail + ")" : ""));
  process.exitCode = results.every(result => result.ok) ? 0 : 1;
}
