import { APIError } from "better-auth/api";
import QRCode from "qrcode";
import { getAuth, MIN_PASSWORD_LENGTH } from "./auth";
import { hasPermission, isEditorRole, type EditorRole, type Permission } from "./roles";

export type Editor = {
  id: string;
  name: string;
  email: string;
  role: EditorRole | null;
};

/**
 * Who is making a console request. Only `signed_in` editors have completed
 * MFA; `enrolment_required` accounts have a password session but no verified
 * authenticator yet and may only use the enrolment flow.
 */
export type EditorAccess =
  { status: "signed_out" } | { status: "enrolment_required"; editor: Editor } | { status: "signed_in"; editor: Editor };

export type ProvisionEditorInput = {
  email: string;
  name: string;
  password: string;
  /** `null` creates an account without console permissions. */
  role: EditorRole | null;
};

/**
 * Creates an editor account with a password. This is the only way accounts are
 * created: there is no public sign-up. The editor enrols an authenticator app
 * the first time they sign in.
 */
export async function provisionEditor(input: ProvisionEditorInput): Promise<void> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (!name) throw new Error("Enter the editor's name.");
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Passwords must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (input.role !== null && !isEditorRole(input.role)) throw new Error(`Unknown role "${String(input.role)}".`);

  const context = await getAuth().$context;
  if (await context.internalAdapter.findUserByEmail(email)) {
    throw new Error(`An account for ${email} already exists.`);
  }
  const user = await context.internalAdapter.createUser(
    { email, name, emailVerified: true, role: input.role },
    { method: "admin" },
  );
  await context.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await context.password.hash(input.password),
  });
}

export type SignInResult =
  { outcome: "invalid_credentials" } | { outcome: "verification_required" } | { outcome: "enrolment_required" };

/** First sign-in step: checks the password and starts the second-factor step. */
export async function signInWithPassword(
  requestHeaders: Headers,
  email: string,
  password: string,
): Promise<SignInResult> {
  try {
    const result = await getAuth().api.signInEmail({
      body: { email: email.trim().toLowerCase(), password, rememberMe: false },
      headers: requestHeaders,
    });
    return "twoFactorRedirect" in result && result.twoFactorRedirect
      ? { outcome: "verification_required" }
      : { outcome: "enrolment_required" };
  } catch (error) {
    if (error instanceof APIError) return { outcome: "invalid_credentials" };
    throw error;
  }
}

export type CodeResult = { ok: true } | { ok: false; reason: "invalid_code" | "expired" | "locked" };

function codeFailure(error: unknown): CodeResult {
  if (!(error instanceof APIError)) throw error;
  const code = (error.body as { code?: string } | undefined)?.code;
  if (code === "ACCOUNT_TEMPORARILY_LOCKED") return { ok: false, reason: "locked" };
  if (code === "INVALID_CODE") return { ok: false, reason: "invalid_code" };
  return { ok: false, reason: "expired" };
}

/** Second sign-in step: verifies the authenticator code and starts the session. */
export async function verifySignInCode(requestHeaders: Headers, code: string): Promise<CodeResult> {
  try {
    await getAuth().api.verifyTOTP({
      body: { code: code.replace(/\s/g, ""), trustDevice: false },
      headers: requestHeaders,
    });
    return { ok: true };
  } catch (error) {
    return codeFailure(error);
  }
}

export type TotpEnrolment = {
  /** Base32 key for manual entry in an authenticator app. */
  setupKey: string;
  /** `otpauth://` URI encoded in the QR code. */
  uri: string;
  /** SVG markup of a QR code for the URI. */
  qrCodeSvg: string;
};

/** Generates a new authenticator secret for the signed-in account after re-checking its password. */
export async function startTotpEnrolment(
  requestHeaders: Headers,
  password: string,
): Promise<{ ok: true; enrolment: TotpEnrolment } | { ok: false; reason: "invalid_password" }> {
  try {
    const result = await getAuth().api.enableTwoFactor({
      body: { password, method: "totp" },
      headers: requestHeaders,
    });
    if (result.method !== "totp") throw new Error("Authenticator enrolment did not return a TOTP URI.");
    const enrolment = await describeTotpUri(result.totpURI);
    if (!enrolment) throw new Error("Authenticator enrolment returned an invalid TOTP URI.");
    return { ok: true, enrolment };
  } catch (error) {
    if (error instanceof APIError) return { ok: false, reason: "invalid_password" };
    throw error;
  }
}

/** Display details for an `otpauth://totp/` URI, or undefined if it isn't one. */
export async function describeTotpUri(uri: string): Promise<TotpEnrolment | undefined> {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return undefined;
  }
  const setupKey = url.searchParams.get("secret");
  if (url.protocol !== "otpauth:" || url.host !== "totp" || !setupKey || !/^[A-Z2-7]+=*$/.test(setupKey)) {
    return undefined;
  }
  const qrCodeSvg = await QRCode.toString(uri, { type: "svg", margin: 2 });
  return { setupKey, uri, qrCodeSvg };
}

/**
 * Confirms enrolment with a code from the authenticator. Other sessions for the
 * account are revoked so a password-only session can't inherit MFA status.
 */
export async function completeTotpEnrolment(requestHeaders: Headers, code: string): Promise<CodeResult> {
  const auth = getAuth();
  const current = await auth.api.getSession({ headers: requestHeaders });
  if (!current) return { ok: false, reason: "expired" };
  const context = await auth.$context;
  const earlierSessions = await context.internalAdapter.listSessions(current.user.id);
  try {
    await auth.api.verifyTOTP({ body: { code: code.replace(/\s/g, "") }, headers: requestHeaders });
  } catch (error) {
    return codeFailure(error);
  }
  // Verification replaced the current session with a new one; end every earlier session.
  for (const session of earlierSessions) await context.internalAdapter.deleteSession(session.token);
  return { ok: true };
}

export async function signOut(requestHeaders: Headers): Promise<void> {
  await getAuth().api.signOut({ headers: requestHeaders });
}

/** Resolves the current request's editor and how far through sign-in they are. */
export async function getEditorAccess(requestHeaders: Headers): Promise<EditorAccess> {
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return { status: "signed_out" };
  const { user } = session;
  const editor: Editor = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: isEditorRole(user.role) ? user.role : null,
  };
  return user.twoFactorEnabled ? { status: "signed_in", editor } : { status: "enrolment_required", editor };
}

export function editorCan(editor: Editor, permission: Permission): boolean {
  return hasPermission(editor.role, permission);
}
