/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The app's database's own URL, such as `https://<db>.olympus-use1.hercules.cloud`, or a local server's. */
  readonly VITE_OLYMPUS_URL?: string;
  /** The database, on a local server only, which serves databases by name. */
  readonly VITE_OLYMPUS_DB?: string;
}
