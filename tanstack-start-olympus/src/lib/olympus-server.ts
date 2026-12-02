import { OlympusHttpClient } from "@usehercules/olympus/client";
import { getIdTokenAction } from "@usehercules/auth-tanstack";

function olympusAddress(): { url: string; db: string } {
  const url = import.meta.env.VITE_OLYMPUS_URL;
  const db = import.meta.env.VITE_OLYMPUS_DB;
  if (!url || !db) {
    throw new Error("VITE_OLYMPUS_URL or VITE_OLYMPUS_DB is not set.");
  }
  return { url, db };
}

/** Fresh unauthenticated Olympus client for server functions and server route handlers (loaders already have `context.olympusQueryClient.http`). */
export function publicOlympusClient(): OlympusHttpClient {
  const { url, db } = olympusAddress();
  return new OlympusHttpClient(url, { db });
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
