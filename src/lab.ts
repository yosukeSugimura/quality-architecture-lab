import { randomBytes } from "node:crypto";
import { startDatabase } from "./infrastructure/lab-db.ts";
import { repository } from "./infrastructure/postgres.ts";
import { server } from "./infrastructure/http.ts";
import { localListener } from "./infrastructure/listener.ts";

if (!process.stdout.isTTY) throw new Error("interactive local demo only");
const controller = new AbortController();
let stop: (()=>Promise<void>) | undefined;
for (const signal of ["SIGINT","SIGTERM"] as const) process.once(signal,()=>{
  controller.abort();
  if (stop) void stop().catch(()=>{console.error("lab cleanup failed");process.exitCode=1;});
});
const tokens = new Map<string,string>();
for (const user of ["viewer","editor","other"]) tokens.set(randomBytes(24).toString("hex"),user);
try {
  const db = await startDatabase(controller.signal);
  const app = server(repository(db.pool), req => {
    const header = req.headers.authorization;
    const userId = header?.startsWith("Bearer ") ? tokens.get(header.slice(7)) : undefined;
    return userId ? {kind:"authenticated",userId} : {kind:"unauthenticated"};
  });
  const listener = localListener(app, db.cleanup);
  stop = listener.stop;
  try {
    await listener.start(controller.signal);
    controller.signal.throwIfAborted();
    const address = app.address();
    if (!address || typeof address === "string") throw new Error("invalid listener");
    console.log("Local lab: http://127.0.0.1:"+address.port);
    // Local terminal only; not intended for CI or persisted evidence.
    for (const [token,user] of tokens) console.log(user+": "+token);
  } catch { await stop(); throw new Error("startup failed"); }
} catch {
  console.error("lab startup or cleanup failed; inspect local owned containers before retrying");
  process.exitCode=1;
}
