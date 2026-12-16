import { useEffect, useState } from "react";
import { HerculesAuthProvider } from "@usehercules/auth/react";
import { SignOutContext, type SignOutState } from "@/hooks/use-auth.ts";

const pendingKey = "hercules-auth:signout-pending";

function resumeSignOut(): SignOutState {
  // Keep the retry on reload. A completed provider redirect starts a fresh
  // navigation, so it must leave the button ready for a new sign-in.
  try {
    const [navigation] = performance.getEntriesByType("navigation");
    return {
      pending:
        navigation instanceof PerformanceNavigationTiming &&
        navigation.type === "reload" &&
        sessionStorage.getItem(pendingKey) === "1",
    };
  } catch {
    return { pending: false };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const signOut = useState<SignOutState>(resumeSignOut);
  const { pending } = signOut[0];
  useEffect(() => {
    try {
      if (pending) sessionStorage.setItem(pendingKey, "1");
      else sessionStorage.removeItem(pendingKey);
    } catch {
      // Frames that block storage can still retry in memory.
    }
  }, [pending]);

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
      <SignOutContext.Provider value={signOut}>
        {children}
      </SignOutContext.Provider>
    </HerculesAuthProvider>
  );
}
