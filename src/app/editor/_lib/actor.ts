import type { Editor } from "@/modules/access";
import type { Actor } from "@/modules/catalog";

/** How a console account is named in the audit trail. */
export function actorFor(editor: Editor): Actor {
  return { id: editor.id, name: `${editor.name} (${editor.email})` };
}
