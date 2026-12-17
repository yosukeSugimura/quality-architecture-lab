// DB接続の安全境界（ADR 0003）。
// Repository や Test が使う接続は、すべてこのファイルの connect / query を通す。
// 物理接続を取得するたびに、接続先が「この実行が起動・所有するDB」であることを
// 読み取りで確認し、確認できなければその接続でSQLを実行しない（M0-01）。
// Poolの最初の1回だけ確認する方式では、後から作られた物理接続が別の接続先を指しても検出できない。
import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";

export interface VerifiedDatabase {
  query<R extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<R>>;
  connect(): Promise<PoolClient>;
}

export function verifiedDatabase(pool: Pick<Pool, "connect">, verify: (client: PoolClient) => Promise<void>): VerifiedDatabase {
  async function connect(): Promise<PoolClient> {
    rejectAmbientDatabaseConfig(process.env);
    const client = await pool.connect();
    try { await verify(client); return client; }
    catch {
      // 照合できない接続はPoolへ戻さず破棄する（release(true)）。
      // 失敗の詳細は接続情報を含み得るため、固定のメッセージだけを投げる。
      client.release(true);
      throw new Error("database connection verification failed");
    }
  }
  return {
    connect,
    async query<R extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<R>> {
      const client = await connect();
      let discard = false;
      try { return await client.query<R>(sql, values); }
      catch (e) { discard = true; throw e; }
      finally { client.release(discard); }
    },
  };
}

// pg は PGHOST などの PG* 環境変数を暗黙に読む。DATABASE_URL も一般的な接続先の指定方法。
// これらが存在すると、コード上の接続設定と異なるDB（共有DBなど）へ接続し得るため、
// 値を確認せず存在するだけで停止する（Fail-closed）。
export function rejectAmbientDatabaseConfig(env: NodeJS.ProcessEnv): void {
  if (Object.keys(env).some(key => /^(PG|DATABASE_URL$)/i.test(key)))
    throw new Error("ambient database configuration is not allowed");
}

// docker inspect の "<containerId> <ownerLabel>" 出力が、この実行の所有物を指すか確認する。
// 名前の一致だけでは判断しない: 同じ名前の別のコンテナを削除しないよう、
// 実行ごとのランダムな owner label と、起動時に得たコンテナIDの両方を照合する。
export function ownedContainer(identity: string, owner: string, expected?: string): string {
  const parts = identity.split(" ");
  const [id,label] = parts;
  if (parts.length !== 2 || label !== owner || !/^[a-f0-9]{64}$/.test(id) ||
      (expected !== undefined && id !== expected))
    throw new Error("container ownership mismatch");
  return id;
}

// Ownershipを確認できたコンテナだけを削除する。確認に失敗すれば削除を呼ばずに例外になる。
export async function removeOwnedContainer(identity: string, owner: string, expected: string | undefined,
  remove: (id: string) => Promise<unknown>): Promise<void> {
  const id = ownedContainer(identity, owner, expected);
  await remove(id);
}
