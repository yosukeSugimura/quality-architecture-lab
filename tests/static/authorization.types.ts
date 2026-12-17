import type { Action } from "../../src/domain/authorization.ts";
import type { Auth, Repository, Update } from "../../src/application/resource.ts";

// S-01（Static）: role / action・認証結果・更新結果の型の集合をコンパイル時に固定する。
// 型が変わると typecheck（STATIC-TYPECHECK）が失敗する。実行時のroleの正しさは保証しない（U-01の範囲）。
// Compile-only assertions; no runtime execution or external dependencies.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type ActionContract = Assert<Equal<Action, "read" | "update">>;
type AuthKinds = Assert<Equal<Auth["kind"], "authenticated" | "unauthenticated" | "unavailable">>;
type UpdateKinds = Assert<Equal<Update["kind"], "updated" | "missing" | "unknown">>;
type MembershipResult = Assert<Equal<Awaited<ReturnType<Repository["membership"]>>, string | null>>;
// Membership is deliberately untrusted at runtime; do not narrow it to valid roles.
export type StaticContract = [ActionContract, AuthKinds, UpdateKinds, MembershipResult];
