import { createContext } from "react";
import type { AuthContextProps } from "@usehercules/auth/react";

export { useUser, useAuth } from "@usehercules/auth/react";

// The OIDC client keeps the last error after a successful in-place logout.
// Remember which failure was resolved across every button and route.
type AuthError = AuthContextProps["error"];
export const ResolvedSignOutContext = createContext<
  [AuthError, (error: AuthError) => void]
>([undefined, () => {}]);
