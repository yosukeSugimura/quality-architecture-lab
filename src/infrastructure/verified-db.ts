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

export function rejectAmbientDatabaseConfig(env: NodeJS.ProcessEnv): void {
  if (Object.keys(env).some(key => /^(PG|DATABASE_URL$)/i.test(key)))
    throw new Error("ambient database configuration is not allowed");
}

export function ownedContainer(identity: string, owner: string, expected?: string): string {
  const parts = identity.split(" ");
  const [id,label] = parts;
  if (parts.length !== 2 || label !== owner || !/^[a-f0-9]{64}$/.test(id) ||
      (expected !== undefined && id !== expected))
    throw new Error("container ownership mismatch");
  return id;
}

export async function removeOwnedContainer(identity: string, owner: string, expected: string | undefined,
  remove: (id: string) => Promise<unknown>): Promise<void> {
  const id = ownedContainer(identity, owner, expected);
  await remove(id);
}
