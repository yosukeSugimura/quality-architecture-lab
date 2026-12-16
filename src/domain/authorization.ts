export type Action = "read" | "update";
export function allows(role: unknown, action: unknown): boolean {
  return (role === "viewer" && action === "read") ||
    (role === "editor" && (action === "read" || action === "update"));
}
