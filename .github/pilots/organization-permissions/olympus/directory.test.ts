import { olympusTest } from "@usehercules/olympus-cli/test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";

it("requires workspace consent before a provisioned user can create an organization", async () => {
  const backend = await olympusTest({
    dir: "olympus",
    env: {
      HERCULES_OIDC_AUTHORITY: "https://olympus.test",
      HERCULES_OIDC_CLIENT_ID: "app",
      HERCULES_API_KEY: "test",
    },
  });
  const person = { subject: "ada" };
  const { id } = await backend.putUser(person);
  const ada = backend.as(person);
  expect(await ada.query(api.directory.viewer)).toEqual({ id });
  expect(await ada.query(api.directory.organizations, {})).toEqual({
    items: [],
    cursor: null,
  });
  expect(await ada.query(api.directory.organizationCreation)).toEqual({
    items: [{ allowed: false }],
    cursor: null,
  });
  await expect(
    ada.mutation(api.directory.createOrganization, {
      requestId: "create",
      name: "App-created",
    }),
  ).rejects.toThrow();
  await expect(ada.mutation(api.reports.run)).rejects.toThrow();
});
