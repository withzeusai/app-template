import type {
  ArgsArrayForOptionalValidator,
  ArgsArrayToObject,
  DefaultArgsForOptionalValidator,
  RegisteredAction,
  RegisteredMutation,
  RegisteredQuery,
  ReturnValueForOptionalValidator,
  UserIdentity,
} from "convex/server";
import {
  ConvexError,
  type GenericValidator,
  type PropertyValidators,
} from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  action,
  type ActionCtx,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "./_generated/server";

/**
 * Builders for the functions a client can call.
 *
 * Every exported `query`, `mutation`, and `action` is callable by anyone who
 * has this deployment's URL, and the URL ships in the app's JavaScript. So
 * build client-facing functions with these instead of the raw builders:
 *
 * - `authedQuery`, `authedMutation`, `authedAction`: the caller must be signed
 *   in. They throw `UNAUTHENTICATED` otherwise, and give the handler the
 *   caller as `ctx.identity` (and `ctx.user`, the `users` row, in queries and
 *   mutations).
 * - `publicQuery`, `publicMutation`, `publicAction`: anyone may call them,
 *   signed in or not. Use them only for data that is public on purpose.
 *
 * Signed in is not the same as allowed: a handler that reads or writes a
 * document by id must still check that `ctx.user` may touch that document.
 *
 *   export const listMine = authedQuery({
 *     args: {},
 *     handler: async (ctx) =>
 *       await ctx.db
 *         .query("notes")
 *         .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
 *         .collect(),
 *   });
 *
 * Functions only the backend calls (from crons, schedulers, or other
 * functions) should be `internalQuery`, `internalMutation`, or
 * `internalAction` from `./_generated/server`.
 */

export type AuthedQueryCtx = QueryCtx & {
  identity: UserIdentity;
  user: Doc<"users">;
};
export type AuthedMutationCtx = MutationCtx & {
  identity: UserIdentity;
  user: Doc<"users">;
};
export type AuthedActionCtx = ActionCtx & { identity: UserIdentity };

// The same type parameters Convex's own builders take, so `args`, `returns`,
// and the handler's types are checked and inferred the same way.
type ArgsV = PropertyValidators | GenericValidator;
type ReturnsV = PropertyValidators | GenericValidator | void;
type Result<R extends ReturnsV> = ReturnValueForOptionalValidator<R>;
type ArgsArray<A extends ArgsV> = ArgsArrayForOptionalValidator<A>;
type DefaultArgs<A extends ArgsV> = DefaultArgsForOptionalValidator<A>;

/** Throws `UNAUTHENTICATED` unless a user is signed in. */
export async function requireIdentity(
  ctx: Pick<QueryCtx, "auth">,
): Promise<UserIdentity> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "You must be signed in.",
    });
  }
  return identity;
}

/**
 * The signed-in user's `users` row. Throws `UNAUTHENTICATED` when signed out,
 * and `USER_NOT_FOUND` when the row has not been created yet.
 */
export async function requireUser(
  ctx: Pick<QueryCtx, "auth" | "db">,
): Promise<{ identity: UserIdentity; user: Doc<"users"> }> {
  const identity = await requireIdentity(ctx);
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
  if (user === null) {
    throw new ConvexError({
      code: "USER_NOT_FOUND",
      message:
        "The signed-in user has no account record yet. Sign out and sign in again.",
    });
  }
  return { identity, user };
}

/** A query only signed-in users can call. See the top of this file. */
export function authedQuery<
  A extends ArgsV,
  R extends ReturnsV,
  Value extends Result<R> = Result<R>,
  Args extends ArgsArray<A> = DefaultArgs<A>,
>(definition: {
  args: A;
  returns?: R;
  handler: (ctx: AuthedQueryCtx, ...args: Args) => Value;
}): RegisteredQuery<"public", ArgsArrayToObject<Args>, Value> {
  return query({
    args: definition.args,
    returns: definition.returns,
    handler: async (ctx: QueryCtx, ...args: Args) => {
      const authed = { ...ctx, ...(await requireUser(ctx)) };
      return await definition.handler(authed, ...args);
    },
  } as never) as RegisteredQuery<"public", ArgsArrayToObject<Args>, Value>;
}

/** A mutation only signed-in users can call. See the top of this file. */
export function authedMutation<
  A extends ArgsV,
  R extends ReturnsV,
  Value extends Result<R> = Result<R>,
  Args extends ArgsArray<A> = DefaultArgs<A>,
>(definition: {
  args: A;
  returns?: R;
  handler: (ctx: AuthedMutationCtx, ...args: Args) => Value;
}): RegisteredMutation<"public", ArgsArrayToObject<Args>, Value> {
  return mutation({
    args: definition.args,
    returns: definition.returns,
    handler: async (ctx: MutationCtx, ...args: Args) => {
      const authed = { ...ctx, ...(await requireUser(ctx)) };
      return await definition.handler(authed, ...args);
    },
  } as never) as RegisteredMutation<"public", ArgsArrayToObject<Args>, Value>;
}

/**
 * An action only signed-in users can call. See the top of this file.
 *
 * Actions have no `ctx.db`, so the handler gets `ctx.identity` only. To read
 * the `users` row, call an internal query with `ctx.runQuery`.
 */
export function authedAction<
  A extends ArgsV,
  R extends ReturnsV,
  Value extends Result<R> = Result<R>,
  Args extends ArgsArray<A> = DefaultArgs<A>,
>(definition: {
  args: A;
  returns?: R;
  handler: (ctx: AuthedActionCtx, ...args: Args) => Value;
}): RegisteredAction<"public", ArgsArrayToObject<Args>, Value> {
  return action({
    args: definition.args,
    returns: definition.returns,
    handler: async (ctx: ActionCtx, ...args: Args) => {
      const authed = { ...ctx, identity: await requireIdentity(ctx) };
      return await definition.handler(authed, ...args);
    },
  } as never) as RegisteredAction<"public", ArgsArrayToObject<Args>, Value>;
}

/** A query anyone may call, signed in or not. Only for public data. */
export const publicQuery = query;

/** A mutation anyone may call, signed in or not. Only for public writes. */
export const publicMutation = mutation;

/** An action anyone may call, signed in or not. Only for public work. */
export const publicAction = action;
