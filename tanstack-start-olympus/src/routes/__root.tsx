import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import type { OlympusClient } from "@usehercules/olympus/client";
import type { OlympusQueryClient } from "@usehercules/olympus/react-query";
import { getAuthAction, getIdTokenAction } from "@usehercules/auth-tanstack";
import type { ClientUserInfo, NoUserInfo } from "@usehercules/auth-tanstack";
import OlympusAppProvider from "@/components/providers/olympus.tsx";
import ThemeProvider from "@/components/providers/theme.tsx";
import RouteError from "@/components/route-error.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { Toaster } from "@/components/ui/sonner.tsx";
import { TooltipProvider } from "@/components/ui/tooltip.tsx";
import { useAuthErrorToast } from "@/hooks/use-auth-error-toast.ts";
import { site } from "@/lib/site.ts";
import appCss from "@/index.css?url";

// Hercules serves Google Fonts from the app's own origin. The path takes the
// same query as https://fonts.googleapis.com/css2.
const FONTS_HREF =
  "/_hercules/font/css2?family=Geist:wght@100..900&family=Geist+Mono:wght@100..900&family=Noto+Serif:ital,wght@0,100..900;1,100..900&display=swap";

// The client reuses one session snapshot across navigations (`getAuthAction`
// is a round trip) until it is a minute old or the tab was hidden.
const CLIENT_AUTH_TTL_MS = 60_000;

let clientAuth:
  | { promise: Promise<ClientUserInfo | NoUserInfo>; fetchedAt: number }
  | undefined;
let clearsOnHide = false;

function getClientAuth(): Promise<ClientUserInfo | NoUserInfo> {
  if (!clearsOnHide) {
    clearsOnHide = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") clientAuth = undefined;
    });
  }
  const now = Date.now();
  if (
    clientAuth === undefined ||
    now - clientAuth.fetchedAt > CLIENT_AUTH_TTL_MS
  ) {
    const promise = getAuthAction().catch((error: unknown) => {
      // Don't cache a rejection: let the next navigation retry.
      if (clientAuth?.promise === promise) clientAuth = undefined;
      throw error;
    });
    clientAuth = { promise, fetchedAt: now };
  }
  return clientAuth.promise;
}

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
  olympusClient: OlympusClient;
  olympusQueryClient: OlympusQueryClient;
}>()({
  // During SSR the ID token authenticates the server Olympus client; only the
  // sanitized session reaches the browser.
  beforeLoad: async (ctx) => {
    const serverHttpClient = ctx.context.olympusQueryClient.http;
    if (serverHttpClient) {
      const [auth, idToken] = await Promise.all([
        getAuthAction(),
        getIdTokenAction(),
      ]);
      if (idToken) {
        serverHttpClient.setAuth(idToken);
      }
      return { auth };
    }
    return { auth: await getClientAuth() };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0" },
      { title: site.name },
      { name: "description", content: site.tagline },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico" },
      { rel: "stylesheet", href: FONTS_HREF },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  errorComponent: RootRouteError,
  notFoundComponent: NotFound,
  component: RootComponent,
  shellComponent: RootDocument,
});

function RootComponent() {
  const { olympusClient, auth } = Route.useRouteContext();
  useAuthErrorToast(auth.user !== null);
  return (
    <OlympusAppProvider client={olympusClient} initialAuth={auth}>
      <Outlet />
    </OlympusAppProvider>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider>
          <TooltipProvider>
            <Toaster />
            {children}
          </TooltipProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}

function RootRouteError(props: ErrorComponentProps) {
  return (
    <div className="flex min-h-screen bg-background">
      <RouteError {...props} />
    </div>
  );
}

function NotFound() {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname,
    );
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <meta name="robots" content="noindex" />
      <div className="text-center space-y-6">
        <div className="space-y-2">
          <h1 className="text-6xl font-bold text-muted-foreground">404</h1>
          <h2 className="text-2xl font-semibold">Page Not Found</h2>
        </div>
        <p className="text-lg text-muted-foreground max-w-md mx-auto">
          This page does not exist.
        </p>
        <div className="pt-4">
          <Link to="/" className={buttonVariants()}>
            Return to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
