import type { Repository, Resource, Update } from "../application/resource.ts";
import type { VerifiedDatabase } from "./verified-db.ts";

export function repository(pool: VerifiedDatabase): Repository {
  return {
    async membership(tenant, user) {
      const result = await pool.query<{role: string}>(
        "SELECT role FROM lab.memberships WHERE tenant_id=$1 AND user_id=$2", [tenant,user]);
      return result.rows[0]?.role ?? null;
    },
    async read(tenant, id) {
      const result = await pool.query<Resource>(
        "SELECT resource_id AS id,name FROM lab.resources WHERE tenant_id=$1 AND resource_id=$2", [tenant,id]);
      return result.rows[0] ?? null;
    },
    async update(tenant,id,name): Promise<Update> {
      const client = await pool.connect();
      let discard = false;
      try {
        try { await client.query("BEGIN"); } catch (e) { discard = true; throw e; }
        let row: Resource;
        try {
          const result = await client.query<Resource>(
            "UPDATE lab.resources SET name=$3 WHERE tenant_id=$1 AND resource_id=$2 RETURNING resource_id AS id,name",
            [tenant,id,name]);
          if (result.rowCount === 0) {
            await client.query("ROLLBACK");
            return {kind:"missing"};
          }
          if (result.rowCount !== 1 || result.rows.length !== 1) throw new Error("unexpected update count");
          row = result.rows[0];
        } catch (e) {
          discard = true;
          try { await client.query("ROLLBACK"); } catch { /* discard even if rollback fails */ }
          throw e;
        }
        try {
          const commit = await client.query("COMMIT");
          if (commit.command === "ROLLBACK") throw new Error("commit rolled back");
          if (commit.command !== "COMMIT") { discard = true; return {kind:"unknown"}; }
        } catch (e) {
          discard = true;
          // A server SQLSTATE class 23/40 indicates a definite transaction failure.
          const code = (e as {code?: string})?.code;
          if (typeof code === "string" && /^(23|40)[0-9A-Z]{3}$/.test(code) && code !== "40003") throw e;
          if (e instanceof Error && e.message === "commit rolled back") throw e;
          return {kind:"unknown"};
        }
        return {kind:"updated",resource:row};
      } finally { client.release(discard); }
    },
  };
}
