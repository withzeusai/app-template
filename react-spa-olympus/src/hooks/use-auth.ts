import { createContext } from "react";
import type { AuthContextProps } from "@usehercules/auth/react";

export { useUser, useAuth } from "@usehercules/auth/react";

// An embedded sign-out can succeed without navigating away. The OIDC client
// still exposes the old error, so every button must ignore that same error.
export type SignOutState = {
  pending: boolean;
  resolved?: AuthContextProps["error"];
};
export const SignOutContext = createContext<
  [SignOutState, (state: SignOutState) => void]
>([{ pending: false }, () => {}]);
