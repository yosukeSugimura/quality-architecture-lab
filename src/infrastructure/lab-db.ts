import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { verifiedDatabase, rejectAmbientDatabaseConfig, ownedContainer, removeOwnedContainer } from "./verified-db.ts";

const exec = promisify(execFile);
export const postgresImage = "postgres:16.16@sha256:dd87c419ad69e8562b03fd781b009f1c3c8bc23e01aa3b95621b7397385691f8";
const db = "quality_lab";
const role = "lab_app";
const docker = async (...args: string[]) => {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  return (await exec("docker", ["--host", "unix:///var/run/docker.sock", ...args],
    { env, timeout: 120000, maxBuffer: 1024 * 1024 })).stdout.trim();
};
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve,ms));

export function validateBinding(binding: string): number {
  const match = /^127\.0\.0\.1:(\d+)$/.exec(binding);
  if (!match || match[0] !== binding || Number(match[1]) < 1 || Number(match[1]) > 65535)
    throw new Error("unexpected DB binding");
  return Number(match[1]);
}

export function validateIdentity(rows: readonly Record<string, unknown>[], owner: string): void {
  const row = rows[0];
  if (rows.length !== 1 || row.db !== db || row.role !== role || row.owner !== owner ||
      row.super !== false || row.createdb !== false || row.createrole !== false ||
      row.replication !== false || row.bypass !== false)
    throw new Error("database identity mismatch");
}

// A narrow observation seam for deterministic cancellation/failure tests.
// No connection settings, credentials, container ID or Docker command override.
type StartupStage = "container-created" | "bootstrap-complete" | "identity-verified";
export async function startDatabase(signal?: AbortSignal, checkpoint?: (stage: StartupStage) => void) {
  rejectAmbientDatabaseConfig(process.env);
  signal?.throwIfAborted();
  const owner = randomUUID();
  const name = "quality-lab-" + owner;
  const adminPassword = randomBytes(24).toString("hex");
  const password = randomBytes(24).toString("hex");
  let pool: pg.Pool | undefined;
  let container: string | undefined;
  let cleanupPromise: Promise<void> | undefined;
  function cleanup() { return cleanupPromise ??= dispose(); }
  async function dispose() {
    let poolError = false;
    try { await pool?.end(); } catch { poolError = true; }
    pool = undefined;
    let inspected: string;
    try { inspected = await docker("inspect","--format","{{.Id}} {{index .Config.Labels \"quality.lab.owner\"}}",name); }
    catch {
      const ids = await docker("ps","-aq","--filter","name=^/"+name+"$");
      if (ids) throw new Error("cleanup: container ownership could not be verified");
      if (poolError) throw new Error("cleanup: pool close failed");
      return;
    }
    await removeOwnedContainer(inspected, owner, container, id => docker("rm","-f","-v",id));
    if (poolError) throw new Error("cleanup: pool close failed");
  }
  try {
    signal?.throwIfAborted();
    container = await docker("run","-d","--name",name,"--label","quality.lab.owner="+owner,
      "--publish","127.0.0.1::5432","--env","POSTGRES_DB="+db,
      "--env","POSTGRES_PASSWORD="+adminPassword,postgresImage);
    checkpoint?.("container-created");
    signal?.throwIfAborted();
    if (!/^[a-f0-9]{64}$/.test(container)) throw new Error("invalid container identity");
    const binding = await docker("port",container,"5432/tcp");
    const port = validateBinding(binding);
    const identity = await docker("inspect","--format","{{.Id}} {{index .Config.Labels \"quality.lab.owner\"}}",name);
    ownedContainer(identity, owner, container);
    let ready = false;
    for (let i=0;i<60;i++) {
      signal?.throwIfAborted();
      // TCP readiness avoids the temporary Unix-socket-only bootstrap server.
      try { await docker("exec",container,"pg_isready","-h","127.0.0.1","-U","postgres","-d",db); ready=true; break; }
      catch { await pause(500); }
    }
    if (!ready) throw new Error("database not ready");
    signal?.throwIfAborted();
    // Admin bootstrap occurs only inside the container we own; never on a network-supplied DB.
    const bootstrap = "CREATE ROLE "+role+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+password+"';"+
      " REVOKE CONNECT ON DATABASE "+db+" FROM PUBLIC; GRANT CONNECT ON DATABASE "+db+" TO "+role+";"+
      " REVOKE CONNECT ON DATABASE postgres FROM PUBLIC; REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;"+
      " CREATE SCHEMA lab AUTHORIZATION "+role+";"+
      " CREATE TABLE lab.identity (owner text PRIMARY KEY); INSERT INTO lab.identity VALUES ('"+owner+"');"+
      " GRANT SELECT ON lab.identity TO "+role+";";
    await docker("exec",container,"psql","-X","-v","ON_ERROR_STOP=1","-U","postgres","-d",db,"-c",bootstrap);
    checkpoint?.("bootstrap-complete");
    signal?.throwIfAborted();
    // No connectionString, no arbitrary host, no implicit SSL or credentials.
    rejectAmbientDatabaseConfig(process.env);
    pool = new pg.Pool({host:"127.0.0.1",port,database:db,user:role,password,
      ssl:false,connectionTimeoutMillis:3000,statement_timeout:8000,query_timeout:10000,max:1});
    pool.on("error",()=>console.error("idle lab database connection failed"));
    const guarded = verifiedDatabase(pool, async client => {
      rejectAmbientDatabaseConfig(process.env);
      const result = await client.query("SELECT current_database() AS db,current_user AS role, r.rolsuper AS super, r.rolcreatedb AS createdb, r.rolcreaterole AS createrole, r.rolreplication AS replication, r.rolbypassrls AS bypass, i.owner FROM pg_roles r CROSS JOIN lab.identity i WHERE r.rolname=current_user");
      validateIdentity(result.rows, owner);
    });
    signal?.throwIfAborted();
    const initial = await guarded.connect();
    let initialized = false;
    try {
      checkpoint?.("identity-verified");
      signal?.throwIfAborted();
      await initial.query("CREATE TABLE lab.memberships (tenant_id text NOT NULL,user_id text NOT NULL,role text NOT NULL CHECK(role IN ('viewer','editor')),PRIMARY KEY(tenant_id,user_id));"+
      "CREATE TABLE lab.resources (tenant_id text NOT NULL,resource_id text NOT NULL,name text NOT NULL,PRIMARY KEY(tenant_id,resource_id));"+
      "INSERT INTO lab.memberships VALUES ('a','viewer','viewer'),('a','editor','editor'),('b','other','editor');"+
      "INSERT INTO lab.resources VALUES ('a','same','Alpha'),('b','same','Beta'),('b','only-b','Only B');");
      initialized = true;
    } finally { initial.release(!initialized); }
    signal?.throwIfAborted();
    return {pool:guarded,cleanup};
  } catch {
    try { await cleanup(); } catch { throw new Error("lab database startup and cleanup failed"); }
    // Docker/pg errors can include command arguments or credentials. Never propagate them.
    throw new Error("lab database startup failed");
  }
}
