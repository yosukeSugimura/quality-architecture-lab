import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { server, type Authenticate } from "../../src/infrastructure/http.ts";
import { localListener } from "../../src/infrastructure/listener.ts";
import type { Auth, Repository, Update } from "../../src/application/resource.ts";

type Options = {
  auth?: Auth;
  authThrows?: boolean;
  role?: string;
  failure?: "membership" | "read";
  update?: Update;
};
export type Call = [operation: string, ...args: string[]];
export const resourcePath = "/tenants/a/resources/same";
export const syntheticMarker = "synthetic-internal-detail";

// HTTP Adapterを loopback で起動し、認証Portと Repository を差し替えて呼び出しを記録する。
// Repository は実DBを使わない。失敗注入（membership / read の例外、update の結果）と
// 呼び出し列の観測だけを提供する。listenerはテスト終了時に必ず停止する。
export async function httpPort(t: TestContext, options: Options = {}) {
  const calls: Call[] = [];
  const authenticate: Authenticate = () => {
    calls.push(["auth"]);
    if (options.authThrows) throw new Error(syntheticMarker);
    return options.auth ?? {kind:"authenticated",userId:"viewer"};
  };
  const repo: Repository = {
    async membership(tenant, user) {
      calls.push(["membership",tenant,user]);
      if (options.failure === "membership") throw new Error(syntheticMarker);
      return options.role ?? "viewer";
    },
    async read(tenant,id) {
      calls.push(["read",tenant,id]);
      if (options.failure === "read") throw new Error(syntheticMarker);
      return {id:"same",name:"Alpha"};
    },
    async update(tenant,id,name) {
      calls.push(["update",tenant,id,name]);
      // No successful update is needed in these negative/failure cases.
      if (!options.update) throw new Error("unexpected update call");
      return options.update;
    },
  };
  const app = server(repo, authenticate);
  const listener = localListener(app, async()=>{});
  t.after(async()=>{await listener.stop(); assert.equal(app.listening,false);});
  await listener.start(new AbortController().signal);
  const address = app.address();
  assert.ok(address && typeof address !== "string");
  assert.equal(address.address,"127.0.0.1");
  const base = "http://127.0.0.1:" + address.port;
  async function request(path = resourcePath, method: "GET"|"PATCH" = "GET", body?: string,
    extra: Record<string,string> = {}) {
    // Accept only origin-relative paths. Redirects never leave the owned listener.
    assert.ok(path.startsWith("/") && !path.startsWith("//"));
    const headers = {...(body === undefined ? {} : {"content-type":"application/json"}), ...extra};
    const response = await fetch(base + path, {
      method, headers, body, redirect:"error", signal:AbortSignal.timeout(3000),
    });
    assert.match(response.headers.get("content-type") ?? "", /^application\/json(?:;|$)/i);
    return {status:response.status,body:await response.json()};
  }
  return {calls,request};
}
