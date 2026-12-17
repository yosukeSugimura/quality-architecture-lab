// 認可Policy（C-03 / C-04 / C-05、Guarantee S-01 / U-01）。
// HTTP・DB・I/Oに依存しない純粋関数にして、role × action の全分岐をUnit Testだけで確定させる。
//
// Default Deny: 明示的に許可した組み合わせ以外はすべて拒否する。
//   viewer → read のみ / editor → read・update
// 引数を unknown で受けるのは、roleがDBのmembershipから実行時に届く値だから。
// 型の上では Action に絞れても、未知のroleや想定外のactionが実際に渡る可能性を前提にする
// （tests/static/authorization.types.ts でも、membershipの戻り値を意図的に string のままにしている）。
export type Action = "read" | "update";
export function allows(role: unknown, action: unknown): boolean {
  return (role === "viewer" && action === "read") ||
    (role === "editor" && (action === "read" || action === "update"));
}
