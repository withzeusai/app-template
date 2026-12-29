import { OlympusHttpClient } from "@usehercules/olympus/client";
import { getIdTokenAction } from "@usehercules/auth-tanstack";

/** The app's database's own URL; VITE_OLYMPUS_DB only for a local server, which serves databases by name. */
function olympusAddress(): { url: string; db?: string } {
  const url = import.meta.env.VITE_OLYMPUS_URL;
  const db = import.meta.env.VITE_OLYMPUS_DB;
  if (!url) {
    throw new Error("VITE_OLYMPUS_URL is not set.");
  }
  return db ? { url, db } : { url };
}

/** Fresh unauthenticated Olympus client for server functions and server route handlers (loaders already have `context.olympusQueryClient.http`). */
export function publicOlympusClient(): OlympusHttpClient {
  const { url, ...options } = olympusAddress();
  return new OlympusHttpClient(url, options);
}

/** Same as {@link publicOlympusClient}, authenticated with the current session's ID token when there is one; never send the token to the client. */
export async function authenticatedOlympusClient(): Promise<OlympusHttpClient> {
  const client = publicOlympusClient();
  const idToken = await getIdTokenAction();
  if (idToken) {
    client.setAuth(idToken);
  }
  return client;
}
