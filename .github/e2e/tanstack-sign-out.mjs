import { expect } from "@playwright/test";

export const signOutCases = [
  ["signing out clears the session across page loads", "success"],
  ["signing out can be retried when the gate fails", "retry"],
  ["signing out can be retried after a gate failure and a reload", "reload"],
];

export async function checkSignOut(page, scenario) {
  const failFirst = scenario !== "success";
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
    // The app session is gone even though the gate still needs a retry.
    await expect(page.getByTestId("current-user")).toHaveCount(0);
    if (scenario === "reload") {
      const response = await page.reload();
      expect(await response.text()).not.toContain(process.env.E2E_USER_EMAIL);
      await expect(page.getByTestId("current-user")).toHaveCount(0);
    }
    await expect(signOut).toBeEnabled();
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
