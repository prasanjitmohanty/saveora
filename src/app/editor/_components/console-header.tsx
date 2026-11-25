import Link from "next/link";
import { editorCan, type Editor } from "@/modules/access";
import { signOutAction } from "../auth-actions";
import { linkClass, secondaryButtonClass } from "./fields";

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <button type="submit" className={secondaryButtonClass}>
        Sign out
      </button>
    </form>
  );
}

/** Console navigation shown at the top of every signed-in console page. */
export function ConsoleHeader({ editor }: { editor: Editor }) {
  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
      <nav aria-label="Editor console">
        <ul className="flex flex-wrap gap-6">
          <li>
            <Link href="/editor" className={linkClass}>
              Console home
            </Link>
          </li>
          {editorCan(editor, "catalog:edit") && (
            <>
              <li>
                <Link href="/editor/products/new" className={linkClass}>
                  Create a Product
                </Link>
              </li>
              <li>
                <Link href="/editor/reports" className={linkClass}>
                  Shopper reports
                </Link>
              </li>
            </>
          )}
          {editorCan(editor, "ingestion:view") && (
            <li>
              <Link href="/editor/ingestion" className={linkClass}>
                Feed ingestion
              </Link>
            </li>
          )}
          {editorCan(editor, "reporting:view") && (
            <li>
              <Link href="/editor/reporting" className={linkClass}>
                Owner reporting
              </Link>
            </li>
          )}
        </ul>
      </nav>
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-sm text-slate-700">Signed in as {editor.name}</p>
        <SignOutButton />
      </div>
    </div>
  );
}
