import { expect } from "@playwright/test";

export async function checkSignOut(page, failFirst) {
  // The app has already cleared its session when the dispatcher fails.
  const methods = [];
  await page.route("**/_hercules/gate/callback/logout", (route) => {
    methods.push(route.request().method());
    return route.fulfill({
      status: failFirst && methods.length === 1 ? 503 : 204,
    });
  });
  const signOut = page.getByRole("button", {
    name: "Sign out of your account",
  });
  await signOut.click();
  if (failFirst) {
    await expect(
      page.getByText("Sign-out could not finish. Please try again."),
    ).toBeVisible();
    await signOut.click();
  }
  await expect(page).toHaveURL("/");
  expect(methods).toEqual(failFirst ? ["POST", "POST"] : ["POST"]);

  // A fresh server render must see the session as signed out too.
  const response = await page.goto("/ci-e2e-private");
  expect(await response.text()).not.toContain(process.env.E2E_USER_EMAIL);
  await expect(
    page.getByRole("button", { name: "Sign in to your account" }),
  ).toBeEnabled();
}
