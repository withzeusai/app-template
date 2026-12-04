import {
  QueryClient,
  hashKey,
  type QueryFunctionContext,
} from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { OlympusProvider } from "@usehercules/olympus/react";
import { OlympusQueryClient } from "@usehercules/olympus/react-query";
import RouteError from "@/components/route-error.tsx";
import { routeTree, type FileRouteTypes } from "./routeTree.gen.ts";

function missingQueryFn({ queryKey }: QueryFunctionContext): never {
  throw new Error(
    `Query ${hashKey(queryKey)} has no queryFn. Pass a queryFn to useQuery() or queryOptions() for data from outside Olympus, and use olympusQuery() from @usehercules/olympus/react-query for Olympus queries.`,
  );
}

export function getRouter() {
  const OLYMPUS_URL = import.meta.env.VITE_OLYMPUS_URL;
  // The app's database's own URL. A local server (`olympus dev`) serves databases by
  // name instead: `app`, unless VITE_OLYMPUS_DB names another.
  const OLYMPUS_DB =
    import.meta.env.VITE_OLYMPUS_DB ?? (OLYMPUS_URL ? undefined : "app");
  if (!OLYMPUS_URL) {
    if (import.meta.env.PROD) {
      throw new Error(
        "VITE_OLYMPUS_URL is not set: the Olympus client cannot connect.",
      );
    }
    console.warn(
      "VITE_OLYMPUS_URL is not set; using a local Olympus server at http://127.0.0.1:3210.",
    );
  }

  // Hold requests until auth settles so SSR'd queries never run signed out.
  const olympusQueryClient = new OlympusQueryClient(
    OLYMPUS_URL ?? "http://127.0.0.1:3210",
    {
      ...(OLYMPUS_DB ? { db: OLYMPUS_DB } : {}),
      expectAuth: true,
    },
  );
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Non-Olympus queries need their own `queryFn`.
        queryFn: olympusQueryClient.queryFn(missingQueryFn),
      },
    },
  });
  olympusQueryClient.connect(queryClient);

  const router = createTanStackRouter({
    routeTree,
    context: {
      queryClient,
      olympusClient: olympusQueryClient.client,
      olympusQueryClient,
    },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteError,
    Wrap: ({ children }) => (
      <OlympusProvider client={olympusQueryClient.client}>
        {children}
      </OlympusProvider>
    ),
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

/** Any route path without `$params`, for typing a `<Link to>` prop. */
export type RoutePath = Exclude<FileRouteTypes["to"], `${string}$${string}`>;
