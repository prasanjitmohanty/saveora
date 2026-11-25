/** Console roles. Add a role here, then grant it the least permissions it needs. */
export const editorRoles = ["editor", "operator", "owner"] as const;
export type EditorRole = (typeof editorRoles)[number];

export const permissions = [
  "console:view",
  "catalog:edit",
  "offers:publish",
  "ingestion:view",
  "ingestion:operate",
  "reporting:view",
  "commissions:import",
] as const;
export type Permission = (typeof permissions)[number];

const rolePermissions: Record<EditorRole, readonly Permission[]> = {
  // Editors maintain the catalog and can see what imports did, but not operate them.
  editor: ["console:view", "catalog:edit", "offers:publish", "ingestion:view"],
  // Operators run the feed ingestion (pause and resume Feed Sources) and can't edit the catalog.
  operator: ["console:view", "ingestion:view", "ingestion:operate"],
  // Platform owners review commissions, confirmed earnings, click/quality metrics and import network reports.
  owner: ["console:view", "ingestion:view", "reporting:view", "commissions:import"],
};

export function isEditorRole(value: unknown): value is EditorRole {
  return typeof value === "string" && (editorRoles as readonly string[]).includes(value);
}

/** Whether an account with the given role (or none) holds a permission. */
export function hasPermission(role: EditorRole | null, permission: Permission): boolean {
  return role !== null && rolePermissions[role].includes(permission);
}
