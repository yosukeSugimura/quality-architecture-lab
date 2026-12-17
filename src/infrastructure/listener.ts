import type { Server } from "node:http";

// HTTP Serverを loopback（127.0.0.1）の空きポートで1回だけ起動・停止する。
// 外部のネットワークインターフェースには公開しない（ローカルデモとテスト専用）。
//
// stop は何度呼ばれても1回分の処理を共有し、cleanup（DBコンテナの破棄など）を
// 成否にかかわらず1回だけ実行する。起動処理の途中で停止が要求された場合も、
// listen の完了を待ってから閉じる（M0-08 で起動中の停止を検証）。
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
        // listen の失敗は stop の失敗にしない（cleanup を確実に実行するため）。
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
