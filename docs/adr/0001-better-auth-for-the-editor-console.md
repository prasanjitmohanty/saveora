# Better Auth with mandatory TOTP for the editor console

Editors publish what shoppers see, so console sign-in uses a maintained library rather than hand-rolled crypto: Better Auth (Drizzle adapter, email and password, `twoFactor` TOTP plugin) with its tables in our own PostgreSQL. There is no public sign-up — accounts are provisioned from the command line — and an account without verified TOTP enrolment can only reach the enrolment flow. Every console page and Server Action authorises on the server with a role-to-permission check, so roles can be added with least privilege.

## Consequences

- Sign-in runs through Server Actions calling Better Auth's server API; its HTTP handler is not mounted. Better Auth's request rate limiter therefore does not apply to password attempts; TOTP attempts are still limited per challenge and lock the account after repeated failures. Add password-attempt throttling before exposing the console beyond trusted staff.
- Authenticator recovery (lost device) has no self-service or tooled path yet.
