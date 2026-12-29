import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, test } from "vitest";
import { action, mutation, query } from "./_generated/server";
import { echoSubject, rename, whoAmI } from "./authedTestFunctions";
import { publicAction, publicMutation, publicQuery } from "./functions";
import schema from "./schema";
import { modules } from "./test.setup";

// authedTestFunctions is a test-only module, so the generated `api` does not
// list it. Reference its functions by name instead.
const whoAmIRef = makeFunctionReference<"query">("authedTestFunctions:whoAmI");
const renameRef = makeFunctionReference<"mutation">(
  "authedTestFunctions:rename",
);
const echoSubjectRef = makeFunctionReference<"action">(
  "authedTestFunctions:echoSubject",
);

const identity = {
  subject: "user-1",
  issuer: "https://auth.example.com",
  tokenIdentifier: "https://auth.example.com|user-1",
  name: "Ada",
};

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name: identity.name,
    });
  });
  return { t, signedIn: t.withIdentity(identity), userId };
}

test("authed functions are public, so clients can call them", () => {
  expect(whoAmI.isPublic).toBe(true);
  expect(whoAmI.isQuery).toBe(true);
  expect(rename.isPublic).toBe(true);
  expect(rename.isMutation).toBe(true);
  expect(echoSubject.isPublic).toBe(true);
  expect(echoSubject.isAction).toBe(true);
});

test("authedQuery rejects a caller who is not signed in", async () => {
  const { t } = await setup();

  const call = t.query(whoAmIRef, {});

  await expect(call).rejects.toThrow(/UNAUTHENTICATED/);
});

test("authedQuery rejects a signed-in caller with no users row", async () => {
  const t = convexTest(schema, modules);

  const call = t.withIdentity(identity).query(whoAmIRef, {});

  await expect(call).rejects.toThrow(/USER_NOT_FOUND/);
});

test("authedQuery gives the handler the caller's users row", async () => {
  const { signedIn, userId } = await setup();

  const result = await signedIn.query(whoAmIRef, {});

  expect(result).toEqual({
    userId,
    tokenIdentifier: identity.tokenIdentifier,
  });
});

test("authedMutation rejects a caller who is not signed in", async () => {
  const { t, userId } = await setup();

  const call = t.mutation(renameRef, { name: "Eve" });

  await expect(call).rejects.toThrow(/UNAUTHENTICATED/);
  const user = await t.run(async (ctx) => await ctx.db.get("users", userId));
  expect(user?.name).toBe("Ada");
});

test("authedMutation writes as the signed-in user", async () => {
  const { t, signedIn, userId } = await setup();

  const id = await signedIn.mutation(renameRef, { name: "Grace" });

  expect(id).toBe(userId);
  const user = await t.run(async (ctx) => await ctx.db.get("users", userId));
  expect(user?.name).toBe("Grace");
});

test("authedAction rejects a caller who is not signed in", async () => {
  const { t } = await setup();

  const call = t.action(echoSubjectRef, { suffix: "!" });

  await expect(call).rejects.toThrow(/UNAUTHENTICATED/);
});

test("authedAction gives the handler the caller's identity", async () => {
  const { signedIn } = await setup();

  const result = await signedIn.action(echoSubjectRef, { suffix: "!" });

  expect(result).toBe("user-1!");
});

test("public builders are Convex's own, with no auth check", () => {
  expect(publicQuery).toBe(query);
  expect(publicMutation).toBe(mutation);
  expect(publicAction).toBe(action);
});
