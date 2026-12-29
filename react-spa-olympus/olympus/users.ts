import { query } from "./_generated/server";

/**
 * The signed-in user's document in `auth.users`, or `null` when signed out.
 * Fails with the code `unauthenticated` for a token that names no user of this
 * app, and `suspended` for a suspended one (`FunctionError.code` on the client).
 */
export const getCurrentUser = query({
  args: {},
  handler: (ctx) => ctx.auth.user(),
});
