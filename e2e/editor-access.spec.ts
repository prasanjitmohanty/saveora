import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { closeDb } from "@/db/client";
import { enrolAuthenticator, provisionTestEditor, signInAsNewEditor, submitPassword, totpCode } from "./support/editor";

test.afterAll(async () => {
  await closeDb();
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.describe("Editor console access", () => {
  test("redirects a signed-out visitor to sign in", async ({ page }) => {
    await page.goto("/editor");

    await expect(page).toHaveURL(/\/editor\/sign-in$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to the editor console");
  });

  test("redirects signed-out visitors from every console page", async ({ page }) => {
    const unknownId = "00000000-0000-0000-0000-000000000000";
    for (const path of [
      "/editor/products/new",
      `/editor/products/${unknownId}`,
      `/editor/products/${unknownId}/offers/new`,
      `/editor/offers/${unknownId}`,
    ]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/editor\/sign-in$/);
    }
  });

  test("keeps the console out of search engines and public navigation", async ({ page }) => {
    const response = await page.goto("/editor/sign-in");

    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await page.goto("/");
    await expect(page.locator('a[href^="/editor"]')).toHaveCount(0);
  });

  test("rejects an incorrect password", async ({ page }) => {
    const editor = await provisionTestEditor();
    await submitPassword(page, { ...editor, password: "not-the-right-password" });

    await expect(page.locator(":focus")).toContainText("There is a problem");
    await expect(page.getByLabel("Email address")).toHaveAccessibleDescription(
      /The email address or password is incorrect/,
    );
    await expect(page).toHaveURL(/\/editor\/sign-in$/);
  });

  test("an editor without MFA enrolment can only reach enrolment", async ({ page }) => {
    const editor = await provisionTestEditor();
    await submitPassword(page, editor);

    await expect(page).toHaveURL(/\/editor\/two-factor$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set up your authenticator app");
    for (const path of ["/editor", "/editor/products/new"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/editor\/two-factor$/);
    }
  });

  test("an editor signs in with password and authenticator code", async ({ page }) => {
    const editor = await signInAsNewEditor(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Editor console");

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/editor\/sign-in$/);
    await page.goto("/editor");
    await expect(page).toHaveURL(/\/editor\/sign-in$/);

    await submitPassword(page, editor);
    await expect(page).toHaveURL(/\/editor\/sign-in\/verify$/);
    const code = totpCode(editor.setupKey!);
    const wrongCode = `${(Number(code[0]) + 5) % 10}${code.slice(1)}`;
    await page.getByLabel("Authentication code").fill(wrongCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("Authentication code")).toHaveAccessibleDescription(/The code is incorrect/);

    await page.getByLabel("Authentication code").fill(totpCode(editor.setupKey!));
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/editor$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Editor console");
  });

  test("sets the session cookie as Secure, HttpOnly and SameSite", async ({ page, context }) => {
    await signInAsNewEditor(page);

    const sessionCookie = (await context.cookies()).find((cookie) => cookie.name.includes("session_token"));
    expect(sessionCookie).toMatchObject({ secure: true, httpOnly: true, sameSite: "Strict" });
  });

  test("an account without the editor role is refused", async ({ page }) => {
    const account = await provisionTestEditor(null);
    await submitPassword(page, account);
    await enrolAuthenticator(page, account);

    const response = await page.goto("/editor");
    expect(response?.status()).toBe(403);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("You don’t have permission to do this");
  });

  test("sign-in pages have no detectable WCAG 2.2 AA violations", async ({ page }) => {
    await page.goto("/editor/sign-in");
    await expectNoAxeViolations(page);

    await submitPassword(page, { email: "", name: "", password: "" });
    await expect(page.getByRole("heading", { name: "There is a problem" })).toBeVisible();
    await expectNoAxeViolations(page);

    const editor = await provisionTestEditor();
    await submitPassword(page, editor);
    await expect(page).toHaveURL(/\/editor\/two-factor$/);
    await expectNoAxeViolations(page);
    await page.getByLabel("Password").fill(editor.password);
    await page.getByRole("button", { name: "Create setup key" }).click();
    await expect(page.getByLabel("Setup key")).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
