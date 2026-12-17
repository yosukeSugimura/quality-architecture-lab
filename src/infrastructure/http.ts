// HTTP Adapter。HTTPの構文・ルーティング・応答の形式だけを担当し、
// 認可やDBの判断は Use Case（application/resource.ts）に委ねる。
//
// 認証は Authentication Port（authenticate）として外から注入する。
// 主体はこのPortの結果だけから決まり、URL・query・header・body に書かれた userId / role は
// 主体や権限として使わない（C-01、I-01で偽装入力を検証）。
// Portを差し替えられるため、テストでは認証の成功・失敗・利用不能を実ネットワークなしで再現できる。
import { createServer, type IncomingMessage } from "node:http";
import { execute, error, type Auth, type Repository, type Reply } from "../application/resource.ts";

export type Authenticate = (request: IncomingMessage) => Auth | Promise<Auth>;

// PATCH bodyのJSON構文解析。Content-Type が application/json でない、
// UTF-8として不正、JSONとして不正のいずれも例外にする（意味の検証は normalizeName が担当）。
async function json(request: IncomingMessage): Promise<unknown> {
  const type = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new Error("invalid");
  const chunks: Buffer[] = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) chunks.push(Buffer.from(chunk));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

export function server(repo: Repository, authenticate: Authenticate) {
  const app = createServer(async (req, res) => {
    let reply: Reply;
    try {
      const path = (req.url ?? "").split("?")[0];
      const match = /^\/tenants\/([^/]*)\/resources\/([^/]*)$/.exec(path);
      if (!match || (req.method !== "GET" && req.method !== "PATCH")) {
        // 未対応のメソッド・パスの挙動は Contract の対象外。固定の 404 を返す。
        reply = error(404, "NOT_FOUND");
      } else {
        // HTTP/JSONの構文エラーは、認証より前に 400 として扱いDBへ到達させない（Contractの判定順）。
        // 構文は正しいが内容が不正な body（未知のfield、長さ超過など）は、権限確認の後に
        // Use Case が 400 にする。この2つは段階が異なる。
        let body: unknown;
        let syntaxError = false;
        if (req.method === "PATCH") {
          try { body = await json(req); } catch { syntaxError = true; }
        }
        if (syntaxError) reply = error(400, "INVALID_INPUT");
        else {
          let auth: Auth;
          // 認証Portの例外は「認証基盤を利用できない」として扱う（500、C-08）。
          try { auth = await authenticate(req); } catch { auth = { kind: "unavailable" }; }
          // 不正なpercent-encodingは空のIDにして、Use CaseのID検証（認証の後）で 400 にする。
          let tenant = "", id = "";
          try { tenant = decodeURIComponent(match[1]); id = decodeURIComponent(match[2]); }
          catch { tenant = ""; id = ""; }
          reply = await execute(repo, auth, req.method === "GET" ? "read" : "update", tenant, id, body);
        }
      }
    } catch { reply = error(500, "INTERNAL_ERROR"); }
    // 応答はJSONの固定形式だけ。例外の内容はここまで届かない。
    res.writeHead(reply.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(reply.body));
  });
  // Node.jsがHTTPリクエスト自体を解析できない場合も、同じエラー形式（{"code": ...}）で返す。
  app.on("clientError", (_e, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: 24\r\n\r\n{"code":"INVALID_INPUT"}');
  });
  return app;
}
