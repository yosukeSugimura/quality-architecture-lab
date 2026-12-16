import { createServer, type IncomingMessage } from "node:http";
import { execute, error, type Auth, type Repository, type Reply } from "../application/resource.ts";

export type Authenticate = (request: IncomingMessage) => Auth | Promise<Auth>;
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
        reply = error(404, "NOT_FOUND");
      } else {
        let body: unknown;
        let syntaxError = false;
        if (req.method === "PATCH") {
          try { body = await json(req); } catch { syntaxError = true; }
        }
        if (syntaxError) reply = error(400, "INVALID_INPUT");
        else {
          let auth: Auth;
          try { auth = await authenticate(req); } catch { auth = { kind: "unavailable" }; }
          let tenant = "", id = "";
          try { tenant = decodeURIComponent(match[1]); id = decodeURIComponent(match[2]); }
          catch { tenant = ""; id = ""; }
          reply = await execute(repo, auth, req.method === "GET" ? "read" : "update", tenant, id, body);
        }
      }
    } catch { reply = error(500, "INTERNAL_ERROR"); }
    res.writeHead(reply.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(reply.body));
  });
  app.on("clientError", (_e, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: 24\r\n\r\n{"code":"INVALID_INPUT"}');
  });
  return app;
}
