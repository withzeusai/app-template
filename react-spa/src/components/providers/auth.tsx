import { useState } from "react";
import {
  HerculesAuthProvider,
  type AuthContextProps,
} from "@usehercules/auth/react";
import { ResolvedSignOutContext } from "@/hooks/use-auth.ts";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const resolvedSignOut = useState<AuthContextProps["error"]>();

  return (
    <HerculesAuthProvider
      authority={import.meta.env.VITE_HERCULES_OIDC_AUTHORITY!}
      client_id={import.meta.env.VITE_HERCULES_OIDC_CLIENT_ID!}
      userManagerSettings={{
        prompt: import.meta.env.VITE_HERCULES_OIDC_PROMPT ?? "select_account",
        response_type:
          import.meta.env.VITE_HERCULES_OIDC_RESPONSE_TYPE ?? "code",
        scope:
          import.meta.env.VITE_HERCULES_OIDC_SCOPE ??
          "openid profile email offline_access",
        redirect_uri:
          import.meta.env.VITE_HERCULES_OIDC_REDIRECT_URI ??
          `${window.location.origin}/auth/callback`,
      }}
    >
      <ResolvedSignOutContext.Provider value={resolvedSignOut}>
        {children}
      </ResolvedSignOutContext.Provider>
    </HerculesAuthProvider>
  );
}
