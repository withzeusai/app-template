import { olympusTest } from "@usehercules/olympus-cli/test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";

// Hercules sets these on the app's databases; tests set their own.
const env = {
  HERCULES_OIDC_AUTHORITY: "https://auth.example.com",
  HERCULES_OIDC_CLIENT_ID: "app",
  HERCULES_API_KEY: "test",
};

describe("users", () => {
  it("gives the signed-in user their own document", async () => {
    const backend = await olympusTest({ env });
    const ada = backend.as({
      subject: "ada",
      name: "Ada",
      email: "ada@example.com",
    });

    expect(await ada.query(api.users.getCurrentUser)).toMatchObject({
      name: "Ada",
      email: "ada@example.com",
      status: "active",
    });
  });

  it("gives a signed-out caller null", async () => {
    const backend = await olympusTest({ env });
    expect(await backend.query(api.users.getCurrentUser)).toBeNull();
  });

  it("refuses a suspended user, with a code the client can read", async () => {
    const backend = await olympusTest({ env });
    const ada = backend.as({ subject: "ada", name: "Ada" });
    await ada.query(api.users.getCurrentUser);
    await backend.putUser({ subject: "ada", name: "Ada", status: "suspended" });

    await expect(ada.query(api.users.getCurrentUser)).rejects.toMatchObject({
      code: "suspended",
    });
  });
});
