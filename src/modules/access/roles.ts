/** Console roles. Add a role here, then grant it the least permissions it needs. */
export const editorRoles = ["editor"] as const;
export type EditorRole = (typeof editorRoles)[number];

export const permissions = ["console:view", "catalog:edit", "offers:publish"] as const;
export type Permission = (typeof permissions)[number];

const rolePermissions: Record<EditorRole, readonly Permission[]> = {
  editor: ["console:view", "catalog:edit", "offers:publish"],
};

export function isEditorRole(value: unknown): value is EditorRole {
  return typeof value === "string" && (editorRoles as readonly string[]).includes(value);
}

/** Whether an account with the given role (or none) holds a permission. */
export function hasPermission(role: EditorRole | null, permission: Permission): boolean {
  return role !== null && rolePermissions[role].includes(permission);
}
