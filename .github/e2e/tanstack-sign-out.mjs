import { expect } from "@playwright/test";

export async function checkSignOut(page) {
  // The dispatcher normally clears its own path-scoped cookies here.
  let gateMethod;
  await page.route("**/_hercules/gate/callback/logout", (route) => {
    gateMethod = route.request().method();
    return route.fulfill({ status: 204 });
  });
  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL("/");
  expect(gateMethod).toBe("POST");

  // A fresh server render must see the session as signed out too.
  const response = await page.goto("/ci-e2e-private");
  expect(await response.text()).not.toContain(process.env.E2E_USER_EMAIL);
  await expect(page.getByTestId("sign-in")).toBeVisible();
}
