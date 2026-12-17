import type { Action } from "../../src/domain/authorization.ts";
import type { Auth, Repository, Update } from "../../src/application/resource.ts";

// Compile-only assertions; no runtime execution or external dependencies.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type ActionContract = Assert<Equal<Action, "read" | "update">>;
type AuthKinds = Assert<Equal<Auth["kind"], "authenticated" | "unauthenticated" | "unavailable">>;
type UpdateKinds = Assert<Equal<Update["kind"], "updated" | "missing" | "unknown">>;
type MembershipResult = Assert<Equal<Awaited<ReturnType<Repository["membership"]>>, string | null>>;
// Membership is deliberately untrusted at runtime; do not narrow it to valid roles.
export type StaticContract = [ActionContract, AuthKinds, UpdateKinds, MembershipResult];

// PROBE: controlled static failure (DO NOT MERGE)
export const probeTypeError: number = "not a number";
