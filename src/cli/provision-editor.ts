// Provisions an editor account (there is no public sign-up):
//   npm run editor:provision -- --email ana@example.com --name "Ana Editor" [--role editor|operator|none]
// The password is read from the EDITOR_PASSWORD environment variable, or
// prompted for (without echo) so it never appears in shell history.
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { closeDb } from "@/db/client";
import { editorRoles, isEditorRole, MIN_PASSWORD_LENGTH, provisionEditor, type EditorRole } from "@/modules/access";

async function promptForPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    const lines = createInterface({ input: process.stdin });
    for await (const line of lines) return line;
    return "";
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const mutable = prompt as unknown as { _writeToOutput: (text: string) => void };
  let muted = false;
  const write = mutable._writeToOutput.bind(prompt);
  mutable._writeToOutput = (text) => {
    if (!muted) write(text);
  };
  const question = prompt.question(`Password (at least ${MIN_PASSWORD_LENGTH} characters): `);
  muted = true;
  const password = await question;
  prompt.close();
  process.stdout.write("\n");
  return password;
}

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "editor" },
  },
});

if (!values.email || !values.name) {
  console.error('Usage: npm run editor:provision -- --email <email> --name "<name>" [--role editor|operator|none]');
  process.exit(1);
}
const roleName = values.role ?? "editor";
if (roleName !== "none" && !isEditorRole(roleName)) {
  console.error(`Unknown role "${roleName}". Use one of: ${[...editorRoles, "none"].join(", ")}.`);
  process.exit(1);
}
const role: EditorRole | null = roleName === "none" ? null : (roleName as EditorRole);

try {
  const password = process.env.EDITOR_PASSWORD ?? (await promptForPassword());
  await provisionEditor({ email: values.email, name: values.name, password, role });
  console.log(`Provisioned ${values.email} (role: ${roleName}). They set up an authenticator app at first sign-in.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
