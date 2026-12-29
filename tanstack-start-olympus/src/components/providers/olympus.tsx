import type { OlympusClient } from "@usehercules/olympus/client";
import { OlympusProviderWithAuth } from "@usehercules/olympus/react";
import { useBackendAuth } from "@usehercules/auth-tanstack/client";
import type { ClientUserInfo, NoUserInfo } from "@usehercules/auth-tanstack";
import AuthProvider from "./auth.tsx";

/**
 * Signs the Olympus client in and out with the Hercules session. Hooks that
 * wait for the connection, such as `useOlympusAuth()`, are still loading in
 * the server HTML. For signed-in content there, load it with `olympusQuery()`
 * in a route loader and gate UI on `useAuth().user`.
 */
export default function OlympusAppProvider({
  client,
  initialAuth,
  children,
}: {
  client: OlympusClient;
  initialAuth?: ClientUserInfo | NoUserInfo;
  children: React.ReactNode;
}) {
  return (
    <AuthProvider initialAuth={initialAuth}>
      <OlympusProviderWithAuth client={client} useAuth={useBackendAuth}>
        {children}
      </OlympusProviderWithAuth>
    </AuthProvider>
  );
}
