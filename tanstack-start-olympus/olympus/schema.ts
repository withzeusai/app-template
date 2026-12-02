import { schema } from "@usehercules/olympus/server";

// The app's tables. Its users are in `iam.users`, which every database has:
// Hercules puts a user there when they sign up and keeps their name, email and
// status current, so there is no users table to declare. `ctx.auth.user()`
// reads the caller's document. To keep fields of the app's own on a user:
//
//   import { extend, schema, t, table } from "@usehercules/olympus/server";
//
//   export default schema({
//     "iam.users": extend({ bio: t.string({ optional: true }) }),
//     notes: table({ owner: t.id("iam.users"), text: t.string }).index("by_owner", ["owner"]),
//   });
export default schema({});
