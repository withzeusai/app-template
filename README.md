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
templates check their committed generated code (`olympus/_generated/`) against `pnpm codegen`. Tests that must not ship to apps live in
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
It puts the test user into the database's `auth.users` first, as Hercules does
before it issues a token, and adds a backend function of its own
(`.github/e2e/olympus-backend/`) beside the test routes
(`.github/e2e/olympus-routes/`).

## Dependency updates

Dependabot opens the updates (`.github/dependabot.yml`): version updates after
a 7-day cooldown, and security fixes grouped into one pull request per
template. They merge with nobody involved when all of these pass:

1. **The dependency gate** (`dependabot-auto-merge.yml`, running
   `.github/scripts/dependency-gate.mjs` from the base branch). It clears a
   pull request only if Dependabot wrote and signed every commit and the
   pull request changes only `package.json` and `pnpm-lock.yaml` files, with
   no direct major bump and no package name that is new to the lockfile.
   Every version it adds must also be older than `minimumReleaseAge`, keep
   the trust evidence of earlier releases (pnpm's `trustPolicy:
   no-downgrade`) and add no install script. Then it turns on auto-merge as a
   GitHub App, so that the merge starts `package-and-upload.yml`; a merge
   that `GITHUB_TOKEN` set up would start no workflow. Anything else gets the
   `needs-human-review` label.
2. **The required checks**, including CI's install with
   `--config.strict-dep-builds=true`, which fails on an install script that
   `pnpm-workspace.yaml` does not allow.
3. **Claude Approvals** (`.claude/approvals.yml`), where Claude approves a
   Dependabot-only pull request that its code review passes.

The app needs only the Contents and Pull requests permissions (read and
write), installed on this repository alone. Its client ID and private key are
the **Dependabot** secrets `DEPENDENCY_MERGE_APP_CLIENT_ID` and
`DEPENDENCY_MERGE_APP_PRIVATE_KEY` (Settings → Secrets and variables →
Dependabot): a workflow that Dependabot starts cannot read Actions secrets.
Without them, every Dependabot pull request waits for a person.

Nothing in this setup merges a pull request. GitHub merges once every
required check and approval has passed. `dependency-audit.yml` runs
`pnpm audit` weekly and keeps one `dependency-audit` issue open while any
advisory remains, for the fixes Dependabot cannot make itself, such as a
version pinned by another package.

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
