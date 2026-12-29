import { handleCallbackRoute } from "@usehercules/auth-tanstack";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      // Nothing to store here: Hercules has already put the user into the
      // app's `auth.users`, which `ctx.auth.user()` reads.
      GET: handleCallbackRoute(),
      ANY: () =>
        new Response(null, { status: 405, headers: { allow: "GET, HEAD" } }),
    },
  },
});
