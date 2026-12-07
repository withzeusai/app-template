// Functions for functions.test.ts. This file lives in .github/template-tests,
// so it never ships to apps.
import { v } from "convex/values";
import { authedAction, authedMutation, authedQuery } from "./functions";

export const whoAmI = authedQuery({
  args: {},
  handler: async (ctx) => ({
    userId: ctx.user._id,
    tokenIdentifier: ctx.identity.tokenIdentifier,
  }),
});

export const rename = authedMutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch("users", ctx.user._id, { name: args.name });
    return ctx.user._id;
  },
});

export const echoSubject = authedAction({
  args: { suffix: v.string() },
  handler: async (ctx, args) => `${ctx.identity.subject}${args.suffix}`,
});
