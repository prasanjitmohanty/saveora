import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { editorCan, getEditorAccess, type Editor, type Permission } from "@/modules/access";

const loadAccess = cache(async () => getEditorAccess(await headers()));

/**
 * Authorises the current request for a console permission. Call it at the top
 * of every console page and every console Server Action: signed-out visitors
 * go to sign-in, accounts without verified MFA go to enrolment, and accounts
 * lacking the permission get a 403.
 */
export async function requireEditor(permission: Permission): Promise<Editor> {
  const access = await loadAccess();
  if (access.status === "signed_out") redirect("/editor/sign-in");
  if (access.status === "enrolment_required") redirect("/editor/two-factor");
  if (!editorCan(access.editor, permission)) forbidden();
  return access.editor;
}

export { loadAccess as getEditorAccess };
