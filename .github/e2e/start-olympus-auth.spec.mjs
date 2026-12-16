import { expect, test } from "@playwright/test";
import { checkSignOut } from "./tanstack-sign-out.mjs";

// Runs against tanstack-start-olympus's production build with a real
// olympus-server and a mock OpenID provider (see run-start-olympus.mjs).
// Every test signs in as the same user; the config runs them one at a time.

const USER_EMAIL = process.env.E2E_USER_EMAIL;
const USER_NAME = process.env.E2E_USER_NAME;
// What `getCurrentUser` answers a caller without the session's token.
const ANONYMOUS_RESULT = "anonymous result";

// The root route links its fonts from /_hercules/font, which the dispatcher
// and herculesd serve. `vite preview` does not, and the app's 404 page in its
// place is HTML, which the browser refuses as a stylesheet with a console
// error. Fonts are not under test, so answer with an empty stylesheet.
test.beforeEach(async ({ page }) => {
  await page.route("**/_hercules/font/**", (route) =>
    route.fulfill({ contentType: "text/css", body: "" }),
  );
});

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

/** Collect console errors and uncaught exceptions, such as React's hydration errors. */
function recordErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/**
 * Record every text `selector` shows, from the server HTML on, so a brief
 * switch to another value fails the test even when the page recovers.
 */
async function recordTexts(page, selector) {
  await page.addInitScript((target) => {
    const seen = [];
    window.__ciE2eTexts = seen;
    new MutationObserver(() => {
      for (const element of document.querySelectorAll(target)) {
        const text = element.textContent;
        if (seen.at(-1) !== text) seen.push(text);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, selector);
  return () => page.evaluate(() => window.__ciE2eTexts);
}

async function signIn(page, returnTo) {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.waitForURL((url) => url.pathname === returnTo);
}

/** Wait until Olympus has answered the page's subscriptions over the socket. */
async function waitForQueryResults(messages) {
  await expect
    .poll(() => {
      const subscribed = messages.indexOf("sent:Subscribe");
      return (
        subscribed !== -1 &&
        messages.slice(subscribed).includes("received:Updates")
      );
    })
    .toBe(true);
}

test("a signed-in page keeps its server-rendered Olympus data", async ({
  page,
}) => {
  await signIn(page, "/ci-e2e-private");
  const texts = await recordTexts(page, '[data-testid="current-user"]');
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);

  // A full page load: the server renders with the session, the browser hydrates.
  const response = await page.reload();
  expect(await response.text()).toContain(USER_EMAIL);
  await waitForQueryResults(messages);
  await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);

  // Soft, so a failure reports every symptom: the queries reached Olympus
  // only after the session's token, so the page never showed what a
  // signed-out query returns, and React found nothing to complain about.
  const order = messages.join(", ");
  const authenticated = messages.indexOf("sent:Authenticate(token)");
  expect.soft(authenticated, order).not.toBe(-1);
  expect
    .soft(authenticated, order)
    .toBeLessThan(messages.indexOf("sent:Subscribe"));
  expect.soft(await texts()).toEqual([USER_EMAIL]);
  expect.soft(errors).toEqual([]);
});

test("a signed-in visitor's browser-only queries run as them, and stay live", async ({
  page,
  request,
}) => {
  await signIn(page, "/ci-e2e-live");
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);

  await page.reload();
  await expect(page.getByTestId("live-user")).toHaveText(USER_EMAIL);
  await expect(page.getByTestId("live-name")).toHaveText(USER_NAME);

  // Hercules renames the user. The page follows with no reload: the query's
  // subscription wrote the new result into TanStack Query's cache.
  const user = JSON.parse(process.env.E2E_USER);
  const put = (state) =>
    request.put(process.env.E2E_USERS_URL, { data: { ...user, ...state } });
  const subscriptions = () =>
    messages.filter((message) => message === "sent:Subscribe").length;
  const before = subscriptions();
  expect((await put({ revision: 2, name: "Renamed User" })).ok()).toBe(true);
  await expect(page.getByTestId("live-name")).toHaveText("Renamed User");
  expect(subscriptions()).toBe(before);

  expect((await put({ revision: 3 })).ok()).toBe(true);
  await expect(page.getByTestId("live-name")).toHaveText(USER_NAME);
  expect(errors).toEqual([]);
});

test("a server-rendered page carries decimals, int64s and bytes to the browser", async ({
  page,
}) => {
  const VALUES = "12.30 9007199254740993 1.2.3 decimal bigint bytes";
  const texts = await recordTexts(page, '[data-testid="values"]');
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);

  const response = await page.goto("/ci-e2e-values");
  expect(await response.text()).toContain(VALUES);
  await waitForQueryResults(messages);
  await expect(page.getByTestId("values")).toHaveText(VALUES);
  // The browser hydrated what the server sent, and the subscription's result
  // matched it: the text never changed, and React found nothing to complain about.
  expect.soft(await texts()).toEqual([VALUES]);
  expect(errors).toEqual([]);
});

test("a signed-out visitor's queries run without a token", async ({ page }) => {
  const messages = recordOlympusMessages(page);
  const errors = recordErrors(page);

  // `expectAuth` holds every request until auth settles, and only the auth
  // provider's release lets a signed-out visitor's queries through.
  await page.goto("/ci-e2e-live");
  await expect(page.getByTestId("live-user")).toHaveText(ANONYMOUS_RESULT);
  expect(messages).toContain("sent:Subscribe");
  expect(messages).not.toContain("sent:Authenticate(token)");

  await page.goto("/ci-e2e-private");
  await expect(page.getByTestId("sign-in")).toBeVisible();
  expect(errors).toEqual([]);
});

for (const failFirst of [false, true]) {
  const name = failFirst
    ? "signing out can be retried when the gate fails"
    : "signing out clears the session across page loads";
  test(name, async ({ page }) => {
    const messages = recordOlympusMessages(page);
    await signIn(page, "/ci-e2e-private");
    await waitForQueryResults(messages);
    await expect(page.getByTestId("current-user")).toHaveText(USER_EMAIL);
    await checkSignOut(page, failFirst);
  });
}
