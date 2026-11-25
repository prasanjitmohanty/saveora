// Public interface of the access module: editor accounts, sign-in with
// mandatory TOTP MFA, and role-based console permissions.
export {
  completeTotpEnrolment,
  describeTotpUri,
  editorCan,
  getEditorAccess,
  provisionEditor,
  signInWithPassword,
  signOut,
  startTotpEnrolment,
  verifySignInCode,
  type CodeResult,
  type Editor,
  type EditorAccess,
  type ProvisionEditorInput,
  type SignInResult,
  type TotpEnrolment,
} from "./access";
export { MIN_PASSWORD_LENGTH } from "./auth";
export { editorRoles, hasPermission, isEditorRole, type EditorRole, type Permission } from "./roles";
