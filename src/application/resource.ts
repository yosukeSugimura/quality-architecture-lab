// Use Case: Resourceの参照・名称変更（Product Contract C-01〜C-08）。
// 判定の順序と、Repository / 認証の結果をContract上の応答へ対応付ける責務を持つ。
// HTTPの構文解析はHTTP Adapter（http.ts）、SQLとTransactionはRepository（postgres.ts）が担当する。
import { allows, type Action } from "../domain/authorization.ts";

export type Resource = { id: string; name: string };

// 認証Portの結果。主体（userId）は認証Adapterだけが決める。
// unauthenticated（主体がいない）と unavailable（認証基盤を利用できない）を区別する:
// 前者は 401、後者は利用者の誤りではないため 500（C-01 / C-08）。
export type Auth = { kind: "authenticated"; userId: string } |
  { kind: "unauthenticated" } | { kind: "unavailable" };

// 更新結果。Repositoryは「確定した結果」と「結果不明（unknown）」を区別して返す。
// 確定した失敗は例外として届く。
export type Update = { kind: "updated"; resource: Resource } |
  { kind: "missing" } | { kind: "unknown" };

// Repository Interface。すべての操作が tenant を引数に取り、SQL自体で組織を限定する（C-07）。
// membership が返すroleは string | null のまま扱い、Use Case側で信頼しない（authorization.ts）。
export interface Repository {
  membership(tenant: string, user: string): Promise<string | null>;
  read(tenant: string, id: string): Promise<Resource | null>;
  update(tenant: string, id: string, name: string): Promise<Update>;
}
export type Reply = { status: number; body: Resource | { code: string } };
export const error = (status: number, code: string): Reply => ({ status, body: { code } });
// 成功応答は id / name だけを明示的に組み立てる（Repositoryの行をそのまま返さない）。
const ok = (resource: Resource): Reply => ({ status: 200, body: { id: resource.id, name: resource.name } });
// tenantId / resourceId: ASCII英数字・ハイフン・アンダースコアの1〜64文字（大小文字は区別）。
const validId = (value: string) => /^[A-Za-z0-9_-]{1,64}$/.test(value) && !/[^A-Za-z0-9_-]/.test(value);

// PATCH bodyの検証と正規化（C-06）。
// name だけを持つJSON Objectで、ECMAScriptの trim 後、Unicodeコードポイントで1〜100文字。
// NUL と孤立サロゲートは拒否する。正規化後の値がそのまま永続化され、応答にも使われる（C-05）。
export function normalizeName(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !Object.hasOwn(body, "name")) return null;
  const name = (body as {name: unknown}).name;
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  // 文字列の展開はコードポイント単位。孤立サロゲートは 0xD800〜0xDFFF の単独要素として現れる。
  const chars = [...trimmed];
  if (chars.length < 1 || chars.length > 100 ||
      chars.some(c => { const cp = c.codePointAt(0)!; return cp === 0 || (cp >= 0xD800 && cp <= 0xDFFF); })) return null;
  return trimmed;
}

// 判定順は Product Contract で定めた順序そのもの（実装の都合で決めた順序ではない）:
//   認証 → ID形式 → membership → 組織内のResource存在 → 操作権限 → PATCH入力 → 更新
// どの段階で止まり、どのRepository呼び出しまで到達するかを Integration Test が検証している
// （例: 所属のない主体は membership の確認で止まり、Resourceを読まない = I02-03）。
// 順序を変える場合は、実装より先に Contract のレビューが必要。
export async function execute(repo: Repository, auth: Auth, action: Action,
    tenant: string, id: string, body?: unknown): Promise<Reply> {
  // 認証を最初に確定させる。主体がなければDBに到達させない（C-01）。
  if (auth.kind === "unauthenticated") return error(401, "UNAUTHENTICATED");
  if (auth.kind !== "authenticated") return error(500, "INTERNAL_ERROR");
  if (!validId(tenant) || !validId(id)) return error(400, "INVALID_INPUT");
  try {
    // 権限より先に、所属とResourceの存在を確認する。
    // 「所属していない」と「その組織に存在しない」を同じ 404 にし、
    // 認可されていない主体に他組織のResourceの存在を推測させない（C-02）。
    const role = await repo.membership(tenant, auth.userId);
    if (role === null) return error(404, "NOT_FOUND");
    const resource = await repo.read(tenant, id);
    if (!resource) return error(404, "NOT_FOUND");
    // 403 は、所属していて対象も存在する場合にだけ返る。
    if (!allows(role, action)) return error(403, "FORBIDDEN");
    if (action === "read") return ok(resource);
    // 入力の検証は権限確認の後（C-06: PATCHが許可された主体に対する400）。
    const name = normalizeName(body);
    if (name === null) return error(400, "INVALID_INPUT");
    const result = await repo.update(tenant, id, name);
    // 読み取り後に対象が消えて0件更新になった場合も、存在しないものとして 404（C-02）。
    if (result.kind === "missing") return error(404, "NOT_FOUND");
    // COMMITの結果が不明な場合、成功とも失敗とも断定せず、自動再試行もしない（C-08）。
    // 結果の確定や自動復旧は、このProductの保証範囲外（Product Contract の Non-goals）。
    if (result.kind === "unknown") return error(500, "UPDATE_OUTCOME_UNKNOWN");
    if (result.kind === "updated") return ok(result.resource);
    return error(500, "INTERNAL_ERROR");
  } catch {
    // DBの確定した失敗など。例外の内容（SQLや接続情報を含み得る）は応答にもログにも出さない（C-08）。
    console.error("resource operation failed");
    return error(500, "INTERNAL_ERROR");
  }
}
