// Repository（PostgreSQL）。Use Case の Repository Interface を実装する。
//
// すべてのSQLに tenant_id と resource_id の両方の条件を含める（C-07）。
// 認可（authorization.ts）だけで越境を防ぐ設計にはしない。SQLに条件漏れがあれば、
// 認可が正しくても他組織の同一IDの行を読み書きしてしまうため、
// 実DBの Integration Test（I-02 / I-03）で条件そのものを検証している。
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
    // 更新は1つのTransactionで行う。BEGIN / UPDATE / COMMIT を同じ物理Clientで実行しないと、
    // Transactionとして成立しない（pool.query は呼び出しごとに別の接続を使い得る）。
    //
    // 戻り値と例外の対応（C-08）:
    //   updated : COMMIT の成功を確認できた
    //   missing : 対象が0件。ROLLBACK して 404 へ
    //   例外    : 確定した失敗（COMMIT前の失敗、サーバーが確定的に拒否したCOMMIT）→ 500
    //   unknown : COMMIT の結果を確認できない → 500 UPDATE_OUTCOME_UNKNOWN（成功とは扱わない）
    async update(tenant,id,name): Promise<Update> {
      const client = await pool.connect();
      // true の場合、release 時に接続を破棄する。
      // Transactionの状態が不明・不正な接続を、次の利用者に再利用させないため。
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
          // 主キー上は1件のはず。それ以外の件数はCOMMITせずに失敗とする（指定した1行だけを更新するContract）。
          if (result.rowCount !== 1 || result.rows.length !== 1) throw new Error("unexpected update count");
          row = result.rows[0];
        } catch (e) {
          discard = true;
          try { await client.query("ROLLBACK"); } catch { /* ROLLBACK に失敗しても、接続は破棄される */ }
          throw e;
        }
        // UPDATE が成功しても、COMMIT が成功するまでは更新は確定しない。
        try {
          const commit = await client.query("COMMIT");
          // サーバーが COMMIT を ROLLBACK として完了した: 確定した失敗。
          if (commit.command === "ROLLBACK") throw new Error("commit rolled back");
          if (commit.command !== "COMMIT") { discard = true; return {kind:"unknown"}; }
        } catch (e) {
          discard = true;
          // サーバーが返した SQLSTATE class 23（整合性制約違反）/ 40（Transaction rollback）は確定した失敗。
          // ただし 40003（statement_completion_unknown）は名前のとおり結果不明として扱う。
          const code = (e as {code?: string})?.code;
          if (typeof code === "string" && /^(23|40)[0-9A-Z]{3}$/.test(code) && code !== "40003") throw e;
          if (e instanceof Error && e.message === "commit rolled back") throw e;
          // 上記以外（接続断など）は、COMMIT がサーバーで適用されたかどうかを判断できない。
          return {kind:"unknown"};
        }
        return {kind:"updated",resource:row};
      } finally { client.release(discard); }
    },
  };
}
