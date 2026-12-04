import { useBackendAuth } from "@usehercules/auth/react";
import { OlympusClient } from "@usehercules/olympus/client";
import { OlympusProviderWithAuth } from "@usehercules/olympus/react";

// The app's database's own URL, such as `https://<db>.olympus-use1.hercules.cloud`. A
// local server (`olympus dev`) serves databases by name instead: `app`, unless
// VITE_OLYMPUS_DB names another.
const olympusUrl = import.meta.env.VITE_OLYMPUS_URL ?? "http://127.0.0.1:3210";
const db =
  import.meta.env.VITE_OLYMPUS_DB ??
  (import.meta.env.VITE_OLYMPUS_URL ? undefined : "app");
// Holds every request until the auth provider has loaded and said who's signed in,
// so none runs signed out by mistake.
const client = new OlympusClient(olympusUrl, {
  ...(db ? { db } : {}),
  expectAuth: true,
});

export function OlympusProvider({ children }: { children: React.ReactNode }) {
  return (
    <OlympusProviderWithAuth client={client} useAuth={useBackendAuth}>
      {children}
    </OlympusProviderWithAuth>
  );
}
