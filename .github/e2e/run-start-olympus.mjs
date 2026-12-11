import { copyFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  makeCertificates,
  readAppDir,
  run,
  startBackground,
  waitFor,
} from "./harness.mjs";
import { startOidcProvider, TEST_USER } from "./oidc-provider.mjs";

// End-to-end check of Olympus auth in the tanstack-start-olympus template: the
// browser talks to a real olympus-server, started from the app's own
// @usehercules/olympus-server, while signed in through a mock OpenID provider,
// against the production build served by `vite preview` (the Worker runtime
// the app deploys to). Lint, type check, and the SSR smoke test all pass
// when, for example, a signed-in page's queries reach Olympus before the
// session's token and replace the server-rendered data.
//
// The provider must be HTTPS (openid-client refuses HTTP issuers), so this
// makes a throwaway CA for it and has both the Worker runtime
// (NODE_EXTRA_CA_CERTS, read by Miniflare) and the Olympus server
// (SSL_CERT_FILE) trust it.

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROUTES_DIR = path.join(E2E_DIR, "olympus-routes");
const BACKEND_DIR = path.join(E2E_DIR, "olympus-backend");
const PORT = 4176;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SERVER_ADDR = "127.0.0.1:3298";
const SERVER_URL = `http://${SERVER_ADDR}`;
const CLIENT_ID = "ci-e2e";
const DB = "app";

async function main() {
  const appDir = readAppDir(process.argv.slice(2));
  const workDir = await mkdtemp(path.join(tmpdir(), "ci-e2e-start-olympus-"));
  const routeFiles = (await readdir(ROUTES_DIR)).map((name) => ({
    from: path.join(ROUTES_DIR, name),
    to: path.join(appDir, "src", "routes", name),
  }));
  // Functions the test pages call, beside the template's own.
  const backendFiles = (await readdir(BACKEND_DIR)).map((name) => ({
    from: path.join(BACKEND_DIR, name),
    to: path.join(appDir, "olympus", name),
  }));
  const devVarsFile = path.join(appDir, ".dev.vars");
  const background = [];
  let provider;

  try {
    const certificates = await makeCertificates(workDir);
    provider = await startOidcProvider({
      key: certificates.key,
      cert: certificates.cert,
      clientId: CLIENT_ID,
    });
    console.log(`Mock OpenID provider at ${provider.issuer}`);

    for (const file of [...routeFiles, ...backendFiles]) {
      await copyFile(file.from, file.to);
    }
    // The pages import the added functions' references.
    await run("pnpm", ["codegen"], { cwd: appDir });

    // The server verifies ID tokens against the provider, so it must trust
    // the CA.
    const server = startBackground(
      "olympus-server",
      "pnpm",
      [
        "exec",
        "olympus-server",
        "--dev",
        "--addr",
        SERVER_ADDR,
        "--store",
        `lsm://${path.join(workDir, "e2e-store")}`,
      ],
      {
        cwd: appDir,
        env: { ...process.env, SSL_CERT_FILE: certificates.caBundleFile },
      },
    );
    background.push(server);
    await waitFor(server, "answer", async () => {
      try {
        return (await fetch(`${SERVER_URL}/v1/health`)).ok;
      } catch {
        return false;
      }
    });

    // The variables first: a deploy without the declared ones fails.
    const cli = ["exec", "olympus", "--url", SERVER_URL, "--db", DB];
    for (const [name, value] of [
      ["HERCULES_OIDC_AUTHORITY", provider.issuer],
      ["HERCULES_OIDC_CLIENT_ID", CLIENT_ID],
      ["HERCULES_API_KEY", "ci-e2e-api-key"],
    ]) {
      await run("pnpm", [...cli, "env", "set", name, value], { cwd: appDir });
    }
    await run("pnpm", [...cli, "deploy"], { cwd: appDir });

    // Signing in makes no user: Hercules puts each one into the app's
    // `auth.users` before it issues them a token, and so does this.
    const user = {
      issuer: provider.issuer,
      subject: TEST_USER.sub,
      revision: 1,
      name: TEST_USER.name,
      email: TEST_USER.email,
    };
    await run("pnpm", [...cli, "auth", "put", JSON.stringify(user)], {
      cwd: appDir,
    });

    // The Worker's own environment, which `process.env` reads.
    await writeFile(
      devVarsFile,
      [
        `HERCULES_OIDC_AUTHORITY=${provider.issuer}`,
        `HERCULES_OIDC_CLIENT_ID=${CLIENT_ID}`,
        `HERCULES_AUTH_COOKIE_PASSWORD=${"ci-e2e-cookie-password-".repeat(2)}`,
      ].join("\n") + "\n",
    );

    const appEnv = {
      ...process.env,
      VITE_OLYMPUS_URL: SERVER_URL,
      VITE_OLYMPUS_DB: DB,
      NODE_EXTRA_CA_CERTS: certificates.caFile,
    };
    await run("pnpm", ["build"], { cwd: appDir, env: appEnv });

    const preview = startBackground(
      "vite preview",
      "pnpm",
      [
        "exec",
        "vite",
        "preview",
        "--host",
        "127.0.0.1",
        "--port",
        String(PORT),
        "--strictPort",
      ],
      { cwd: appDir, env: appEnv },
    );
    background.push(preview);
    await waitFor(preview, "answer", async () => {
      try {
        await fetch(BASE_URL, { signal: AbortSignal.timeout(2_000) });
        return true;
      } catch {
        return false;
      }
    });

    try {
      await run(
        "pnpm",
        ["exec", "playwright", "test", "--config", "playwright.config.mjs"],
        {
          cwd: E2E_DIR,
          env: {
            ...process.env,
            E2E_BASE_URL: BASE_URL,
            E2E_USER_EMAIL: TEST_USER.email,
            E2E_USER_NAME: TEST_USER.name,
            // For the test that changes the user as Hercules would.
            E2E_USERS_URL: `${SERVER_URL}/v1/databases/${DB}/auth/users`,
            E2E_USER: JSON.stringify(user),
            E2E_SPECS: "start-olympus-*.spec.mjs",
          },
        },
      );
    } catch (error) {
      for (const handle of background) {
        console.error(`\n${handle.name} output:\n${handle.output()}`);
      }
      throw error;
    }
  } finally {
    for (const handle of background.reverse()) handle.stop();
    await provider?.close();
    for (const file of [...routeFiles, ...backendFiles]) {
      await rm(file.to, { force: true });
    }
    await rm(devVarsFile, { force: true });
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
