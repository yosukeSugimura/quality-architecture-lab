import { allows, type Action } from "../domain/authorization.ts";

export type Resource = { id: string; name: string };
export type Auth = { kind: "authenticated"; userId: string } |
  { kind: "unauthenticated" } | { kind: "unavailable" };
export type Update = { kind: "updated"; resource: Resource } |
  { kind: "missing" } | { kind: "unknown" };
export interface Repository {
  membership(tenant: string, user: string): Promise<string | null>;
  read(tenant: string, id: string): Promise<Resource | null>;
  update(tenant: string, id: string, name: string): Promise<Update>;
}
export type Reply = { status: number; body: Resource | { code: string } };
export const error = (status: number, code: string): Reply => ({ status, body: { code } });
const ok = (resource: Resource): Reply => ({ status: 200, body: { id: resource.id, name: resource.name } });
const validId = (value: string) => /^[A-Za-z0-9_-]{1,64}$/.test(value) && !/[^A-Za-z0-9_-]/.test(value);
export function normalizeName(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !Object.hasOwn(body, "name")) return null;
  const name = (body as {name: unknown}).name;
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  const chars = [...trimmed];
  if (chars.length < 1 || chars.length > 100 ||
      chars.some(c => { const cp = c.codePointAt(0)!; return cp === 0 || (cp >= 0xD800 && cp <= 0xDFFF); })) return null;
  return trimmed;
}
export async function execute(repo: Repository, auth: Auth, action: Action,
    tenant: string, id: string, body?: unknown): Promise<Reply> {
  if (auth.kind === "unauthenticated") return error(401, "UNAUTHENTICATED");
  if (auth.kind !== "authenticated") return error(500, "INTERNAL_ERROR");
  if (!validId(tenant) || !validId(id)) return error(400, "INVALID_INPUT");
  try {
    const role = await repo.membership(tenant, auth.userId);
    if (role === null) return error(404, "NOT_FOUND");
    const resource = await repo.read(tenant, id);
    if (!resource) return error(404, "NOT_FOUND");
    if (!allows(role, action)) return error(403, "FORBIDDEN");
    if (action === "read") return ok(resource);
    const name = normalizeName(body);
    if (name === null) return error(400, "INVALID_INPUT");
    const result = await repo.update(tenant, id, name);
    if (result.kind === "missing") return error(404, "NOT_FOUND");
    if (result.kind === "unknown") return error(500, "UPDATE_OUTCOME_UNKNOWN");
    if (result.kind === "updated") return ok(result.resource);
    return error(500, "INTERNAL_ERROR");
  } catch {
    console.error("resource operation failed");
    return error(500, "INTERNAL_ERROR");
  }
}
