import { expect, test } from "@playwright/test";

// Runs against react-spa-olympus's production build with a real
// olympus-server and a mock OpenID provider (see run-spa.mjs). Every test
// signs in as the same user; the config runs them one at a time.

const USER_EMAIL = process.env.E2E_USER_EMAIL;

/**
 * Collect every message on the Olympus sync socket, in order, as
 * `sent:<type>` and `received:<type>`. Authenticate messages say whether they
 * carry a token: `sent:Authenticate(token)` or `sent:Authenticate(null)`.
 */
function recordOlympusMessages(page) {
  const messages = [];
  page.on("websocket", (socket) => {
    if (!socket.url().includes("/sync")) return;
    const record =
      (direction) =>
      ({ payload }) => {
        let message;
        try {
          message = JSON.parse(payload.toString());
        } catch {
          return;
        }
        const type =
          message.type === "Authenticate"
            ? `Authenticate(${message.token ? "token" : "null"})`
            : message.type;
        messages.push(`${direction}:${type}`);
      };
    socket.on("framesent", record("sent"));
    socket.on("framereceived", record("received"));
  });
  return messages;
}

/** Collect console errors and uncaught exceptions. */
function recordErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function signIn(page) {
  await page.goto("/ci-e2e");
  await page.getByTestId("sign-in").click();
  // Through the provider and /auth/callback, and back.
  await page.waitForURL((url) => url.pathname === "/ci-e2e");
}

test("signing in shows the user's document, and their queries run as them", async ({
  page,
}) => {
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);
  await signIn(page);
  await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);

  // The token went before the page's query, so it ran as the user.
  const order = messages.join(", ");
  const authenticated = messages.indexOf("sent:Authenticate(token)");
  expect.soft(authenticated, order).not.toBe(-1);
  expect
    .soft(authenticated, order)
    .toBeLessThan(messages.lastIndexOf("sent:Subscribe"));
  expect.soft(errors).toEqual([]);

  // A full reload keeps the session, and sends the token before the query.
  const reloaded = recordOlympusMessages(page);
  await page.reload();
  await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);
  const after = reloaded.join(", ");
  expect
    .soft(reloaded.indexOf("sent:Authenticate(token)"), after)
    .toBeLessThan(reloaded.indexOf("sent:Subscribe"));
  expect(errors).toEqual([]);
});

test("a signed-out visitor sends no token", async ({ page }) => {
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);
  await page.goto("/ci-e2e");
  await expect(page.getByTestId("sign-in")).toBeVisible();
  expect(messages).not.toContain("sent:Authenticate(token)");
  expect(errors).toEqual([]);
});

test("signing out signs the client out", async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);
  await page.getByTestId("sign-out").click();
  // Let the provider redirect finish before starting another navigation.
  await expect(page).toHaveURL("/");
  await page.goto("/ci-e2e");
  await expect(
    page.getByRole("button", { name: "Sign in to your account" }),
  ).toBeEnabled();
});

for (const reload of [false, true]) {
  const retry = reload ? "after reloading" : "on the same page";
  test(`sign-out can be retried ${retry} when the gate fails`, async ({
    page,
  }) => {
    await signIn(page);
    await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);

    const methods = [];
    await page.route("**/_hercules/gate/callback/logout", (route) => {
      methods.push(route.request().method());
      return route.fulfill({ status: methods.length === 1 ? 503 : 204 });
    });

    // The backend sees a signed-out user after the first click, so the page
    // replaces the button. The replacement still needs to offer sign-out.
    const signOut = page.getByRole("button", {
      name: "Sign out of your account",
    });
    await signOut.click();
    await expect(page.getByTestId("current-user")).toHaveCount(0);
    await expect(signOut).toBeEnabled();

    // Reload loses the SDK's in-memory error. The gate cookie still needs clearing.
    if (reload) await page.reload();
    await signOut.click();
    await expect(page).toHaveURL("/");
    expect(methods).toEqual(["POST", "POST"]);

    await page.goto("/ci-e2e");
    const signInButton = page.getByRole("button", {
      name: "Sign in to your account",
    });
    await expect(signInButton).toBeEnabled();
    await page.reload();
    await expect(signInButton).toBeEnabled();
  });
}

test("a slow sign-in can finish after the retry button appears", async ({
  page,
}) => {
  // Hold the code exchange until the callback offers a retry. The original
  // attempt should still succeed without a second click or a second code.
  await page.clock.install();
  const exchange = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route("**/token", async (route) => {
    if (route.request().method() === "POST") {
      exchange.resolve();
      await release.promise;
    }
    await route.continue();
  });

  await page.goto("/ci-e2e");
  await page.getByTestId("sign-in").click();
  try {
    await exchange.promise;
    // Advance past the SDK's 20-second retry threshold without slowing CI.
    await page.clock.fastForward(21_000);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  } finally {
    release.resolve();
  }

  await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);
});
