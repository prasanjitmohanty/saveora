import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { provisionEditor, type EditorRole } from "@/modules/access";

export type TestEditor = {
  email: string;
  name: string;
  password: string;
  /** Base32 authenticator key, known once the editor has enrolled. */
  setupKey?: string;
};

/** Provisions a fresh account through the access module (the same path as `npm run editor:provision`). */
export async function provisionTestEditor(role: EditorRole | null = "editor"): Promise<TestEditor> {
  const id = randomUUID();
  const editor = { email: `editor-${id}@saveora.test`, name: `Test Editor ${id.slice(0, 8)}`, password: `pw-${id}` };
  await provisionEditor({ ...editor, role });
  return editor;
}

/** The current code an authenticator app would show for the key. */
export function totpCode(setupKey: string): string {
  return new TOTP({ secret: Secret.fromBase32(setupKey), digits: 6, period: 30 }).generate();
}

export async function submitPassword(page: Page, editor: TestEditor) {
  await page.goto("/editor/sign-in");
  await page.getByLabel("Email address").fill(editor.email);
  await page.getByLabel("Password").fill(editor.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Completes authenticator enrolment for a signed-in editor and records their setup key. */
export async function enrolAuthenticator(page: Page, editor: TestEditor) {
  await expect(page).toHaveURL(/\/editor\/two-factor$/);
  await page.getByLabel("Password").fill(editor.password);
  await page.getByRole("button", { name: "Create setup key" }).click();
  const setupKey = await page.getByLabel("Setup key").inputValue();
  editor.setupKey = setupKey;
  await page.getByLabel("Authentication code").fill(totpCode(setupKey));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page).toHaveURL(/\/editor$/);
}

/** Signs in a newly provisioned console account (an editor by default), enrolling MFA, on the console home page. */
export async function signInAsNewEditor(page: Page, role: EditorRole = "editor"): Promise<TestEditor> {
  const editor = await provisionTestEditor(role);
  await submitPassword(page, editor);
  await enrolAuthenticator(page, editor);
  return editor;
}
