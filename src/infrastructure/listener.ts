import type { Server } from "node:http";

// One loopback listener. Stop waits for the in-flight listen operation to settle.
export function localListener(app: Server, cleanup: () => Promise<void>) {
  let listening: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  function start(signal: AbortSignal): Promise<void> {
    if (stopping || listening) return Promise.reject(new Error("listener already started or stopped"));
    signal.throwIfAborted();
    listening = new Promise<void>((resolve,reject)=>{
      const failed = (error: Error) => reject(error);
      app.once("error",failed);
      app.listen(0,"127.0.0.1",()=>{app.off("error",failed);resolve();});
    });
    return listening;
  }
  function stop(): Promise<void> {
    return stopping ??= (async()=>{
      try {
        await listening?.catch(()=>{});
        if (app.listening) {
          const closed = new Promise<void>((resolve,reject)=>app.close(error=>error?reject(error):resolve()));
          app.closeAllConnections();
          await closed;
        }
      } finally { await cleanup(); }
    })();
  }
  return {start,stop};
}
