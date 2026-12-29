import { schema } from "@usehercules/olympus/server";

// The app's tables. Its users are in `auth.users`, which every database has:
// Hercules puts a user there when they sign up and keeps their name, email and
// status current, so there is no users table to declare, and the app cannot
// write that one. `ctx.auth.user()` reads the caller's document. To keep data
// of the app's own about a user, give it a table with a unique index on the user:
//
//   import { schema, t, table } from "@usehercules/olympus/server";
//
//   export default schema({
//     profiles: table({ user: t.id("auth.users"), bio: t.string({ optional: true }) })
//       .index("by_user", ["user"], { unique: true }),
//     notes: table({ owner: t.id("auth.users"), text: t.string() }).index("by_owner", ["owner"]),
//   });
//
// A function reads that row with `ctx.db.getBy("profiles", "by_user", user._id)`
// and writes it with `ctx.db.upsert("profiles", "by_user", user._id, { insert, patch })`.
export default schema({});
