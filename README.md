# Hercules app templates

The starting points Hercules scaffolds new apps from. Each top-level directory
is one complete template:

| Directory                 | `templateKind`           | Stack                                                        |
| ------------------------- | ------------------------ | ------------------------------------------------------------ |
| `react-spa/`              | `react-spa`              | Vite and React Router single-page app, Convex, Hercules auth |
| `react-spa-olympus/`      | `react-spa-olympus`      | `react-spa` on Olympus instead of Convex                     |
| `tanstack-start/`         | `tanstack-start`         | TanStack Start on Cloudflare Workers, Convex, Hercules auth  |
| `tanstack-start-olympus/` | `tanstack-start-olympus` | `tanstack-start` on Olympus instead of Convex                |

Everything inside a template directory ships to every app made from it.
Repository tooling lives only in `.github/`.

## Working on a template

Each template is a standalone pnpm project with its own lockfile, so run
commands from its directory:

```bash
cd tanstack-start
pnpm install
pnpm dev
```

A change that applies to every template (a shared component, a dependency
bump, an auth fix) can land in one pull request that edits each directory.

## CI

`ci.yml` copies each template's tracked files out of the repository and runs
its install, lint, format check, type checks, build, and tests.
`tanstack-start` and `tanstack-start-olympus` also check their committed route
tree and run an SSR smoke test against a production build. The Olympus
templates check their committed generated code (`olympus/_generated/`; `backend/.olympus/` in `react-spa-olympus`) against `pnpm codegen`. Tests that must not ship to apps live in
`.github/template-tests/<template>/`, and CI copies them into the template
before its checks.

The `e2e` job serves `tanstack-start`'s production build against a local
Convex backend (an anonymous deployment, no Convex account) and a mock
Hercules Auth, then signs in and out in Chromium with Playwright
(`.github/e2e/`). It adds its own test routes to the copied template, so none
of it ships to apps. To run it locally, materialize the templates, install
`tanstack-start`'s and `.github/e2e`'s dependencies, run
`pnpm exec playwright install chromium` in `.github/e2e`, then
`node .github/e2e/run.mjs --app-dir <materialized tanstack-start>`.

The `e2e-start-olympus` job does the same for `tanstack-start-olympus`
against a local `olympus-server`, started from the template's own
`@usehercules/olympus-server`
(`node .github/e2e/run-start-olympus.mjs --app-dir <materialized tanstack-start-olympus>`).
It puts the test user into the database's `iam.users` first, as Hercules does
before it issues a token, and adds a backend function of its own
(`.github/e2e/olympus-backend/`) beside the test routes
(`.github/e2e/olympus-routes/`).

## Publishing

On every push to `main`, `package-and-upload.yml` uploads each template to the
`hercules-app-templates` bucket (served at `https://app-templates.hercules.app`):

| Path                               | Contents                                             |
| ---------------------------------- | ---------------------------------------------------- |
| `<template>/main.tar.gz`           | The template                                         |
| `releases/<sha>/<template>.tar.gz` | Immutable copy of the template                       |
| `main.tar.gz`                      | `react-spa`, at its older path, which Hercules reads |
| `releases/<sha>/legacy.tar.gz`     | `react-spa`, immutable, at its older path            |

## Adding a template

1. Add the template as a new top-level directory with its own `package.json`
   and `pnpm-lock.yaml`.
2. Add it to `templates` in `.github/scripts/materialize-templates.mjs`.
3. Add it to the `check` matrix in `.github/workflows/ci.yml`.
4. Add its directory to the npm entry in `.github/dependabot.yml`.

## Internal Olympus permissions pilot

Generate a separate `react-spa-olympus/` directory for an internal app with
platform-provisioned users and organization permissions. Use an unused output
path. For a compatible published SDK and server, pin their exact release:

```sh
node .github/scripts/materialize-permissions-pilot.mjs \
  --output "$PILOT_DIR/react-spa-olympus" --release "$OLYMPUS_VERSION"
```

For an unreleased build, pack the built Olympus SDK and values packages with
`pnpm pack` in their package directories. Supply the two tarballs instead of a
release. The generator copies them into the app and writes a lockfile.

```sh
node .github/scripts/materialize-permissions-pilot.mjs \
  --output "$PILOT_DIR/react-spa-olympus" --sdk "$SDK_TGZ" --values "$VALUES_TGZ"
node .github/scripts/check-permissions-pilot.mjs \
  --app "$PILOT_DIR/react-spa-olympus" --server "$OLYMPUS_SERVER_BINARY"
```

The acceptance check runs a local issuer and development server. It signs app
and settings requests, enables and revokes workspace consent, and verifies
that a new org’s creator receives a direct owner grant. It switches organizations,
runs an access report, revokes access during suspension and recovers a disabled
org. It then deploys a permission split and verifies that one org can approve its
replacement grants while another keeps using the original permission.
Set `OLYMPUS_PILOT_POSTGRES_URL` to a disposable database to run the same
check on PostgreSQL. It defaults to a temporary SQLite database.
For the generated app's own tests with an unreleased server, run the matching
binary on loopback with `--dev` and set `OLYMPUS_TEST_URL` to its URL.

The multi-tenant pilot opens a user’s sole organization automatically. A user
with multiple organizations can switch between them from the dashboard. Both
direct and group grants count. A new user can sign up with Hercules before
they belong to any organization.

The pilot catalog opts into self-service organization creation. Workspace
consent starts off. If a workspace owner enables creation in Hercules settings,
signed-in app users can create an organization and receive its direct owner
grant. Turning consent off hides the form and blocks new creation requests
from app users. Existing grants still apply.

For a hosted pilot, commit the generated directory at `react-spa-olympus/`
on a dedicated template branch. Select that branch and a compatible Olympus
cell in internal app creation. The pilot requires the Hercules auth backend
that provisions users in both mapped app databases before issuing their
tokens. A workspace owner can also create an organization and assign its
first owner directly through Hercules settings.
