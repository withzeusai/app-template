// Decides whether a Dependabot pull request may merge without a person.
//
//   node .github/scripts/dependency-gate.mjs --base <sha> --head <sha> [--summary <file>]
//
// It reads the two commits' lockfiles and manifests as data and runs none of
// their code. The pull request is eligible only when every one of these holds:
//
// - It changes only package.json and pnpm-lock.yaml files of the templates or
//   of .github/e2e. Workflows, pnpm-workspace.yaml (overrides, build and age
//   policies) and anything else take a person.
// - No package.json gains, loses or reorders anything but dependency ranges,
//   and no direct dependency moves to a new major version.
// - The lockfile adds no package name that was not there before. A version
//   bump of a package already trusted is low risk; a new name is how most
//   dependency attacks arrive.
// - Every version it adds is at least as old as the template's
//   minimumReleaseAge, keeps the trust evidence of the versions published
//   before it (pnpm's `trustPolicy: no-downgrade`, checked here because pnpm
//   10 checks it only while resolving), and adds no install script that the
//   package's previous version did not have.
//
// It prints a Markdown report, appends it to --summary, writes
// `eligible=true|false` to $GITHUB_OUTPUT when that is set, and exits 0 once
// it reached a verdict. Any error exits 1, which the workflow treats as "not
// eligible".

import { execFile } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { parseArgs, promisify } from "node:util";
import { fileURLToPath } from "node:url";

import { templates } from "./materialize-templates.mjs";

const execFileAsync = promisify(execFile);

/** Directories whose dependency files a Dependabot pull request may change. */
export const dependencyDirectories = [...templates, ".github/e2e"];

/** First-party packages, excluded from the release-age hold as in pnpm-workspace.yaml. */
const firstPartyScope = "@usehercules/";

/** pnpm's default hold when a directory sets none: three days. */
const defaultMinimumReleaseAgeMinutes = 4320;

const dependencyFields = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

const installScriptNames = ["preinstall", "install", "postinstall"];

const semverPattern =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Reads the `packages:` section of a pnpm v9 lockfile.
 * @param {string} text
 * @returns {Map<string, Set<string>>} package name to its resolved versions
 */
export function parseLockfilePackages(text) {
  const packages = new Map();
  let inPackages = false;

  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) {
      inPackages = line === "packages:";
      continue;
    }
    if (!inPackages) continue;

    const match = /^ {2}'?([^\s'][^']*?)'?:\s*$/.exec(line);
    if (!match) continue;

    const key = match[1];
    const at = key.lastIndexOf("@");
    if (at <= 0) throw new Error(`Unreadable lockfile package key: ${key}`);

    const name = key.slice(0, at);
    const version = key.slice(at + 1);
    if (!packages.has(name)) packages.set(name, new Set());
    packages.get(name).add(version);
  }

  return packages;
}

/** @param {string} range a package.json range such as ^7.18.5 */
function majorOfRange(range) {
  const match = /(\d+)\.\d+/.exec(range) ?? /(\d+)/.exec(range);
  return match ? Number(match[1]) : undefined;
}

/**
 * Compares a package.json before and after.
 * @returns {string[]} reasons the change needs a person
 */
export function compareManifests(base, head, file) {
  const reasons = [];
  const strip = (manifest) => {
    const rest = { ...manifest };
    for (const field of dependencyFields) delete rest[field];
    return JSON.stringify(rest);
  };

  if (strip(base) !== strip(head)) {
    reasons.push(`${file} changes more than dependency ranges.`);
  }

  for (const field of dependencyFields) {
    const before = base[field] ?? {};
    const after = head[field] ?? {};
    const beforeNames = Object.keys(before);
    const afterNames = Object.keys(after);

    if (beforeNames.join("\n") !== afterNames.join("\n")) {
      reasons.push(`${file} adds, removes or reorders ${field}.`);
      continue;
    }

    for (const name of afterNames) {
      if (before[name] === after[name]) continue;
      const from = majorOfRange(before[name]);
      const to = majorOfRange(after[name]);
      if (from === undefined || to === undefined) {
        reasons.push(
          `${file}: ${name} has a range this check cannot read (${after[name]}).`,
        );
      } else if (to !== from) {
        reasons.push(
          `${file}: ${name} moves to a new major version (${before[name]} → ${after[name]}).`,
        );
      }
    }
  }

  return reasons;
}

function isPrerelease(version) {
  return /^\d+\.\d+\.\d+-/.test(version);
}

/** The trust evidence pnpm reads from a version's registry manifest. */
export function trustEvidence(manifest) {
  if (manifest?._npmUser?.trustedPublisher) return "trustedPublisher";
  if (manifest?.dist?.attestations?.provenance) return "provenance";
  return undefined;
}

const trustRank = { trustedPublisher: 2, provenance: 1 };

/**
 * pnpm's `trustPolicy: no-downgrade`: a version may not carry weaker trust
 * evidence than any version published before it. Prereleases are left out of
 * the comparison for a stable version, as pnpm does.
 * @returns {string | undefined} a reason, when trust went down
 */
export function trustDowngrade(meta, version) {
  const publishedAt = meta.time?.[version];
  if (!publishedAt)
    return `${meta.name}@${version} has no publish time in the registry.`;
  const versionDate = new Date(publishedAt);

  let strongest;
  for (const [other, manifest] of Object.entries(meta.versions ?? {})) {
    if (!isPrerelease(version) && isPrerelease(other)) continue;
    const otherTime = meta.time[other];
    if (!otherTime || !(new Date(otherTime) < versionDate)) continue;
    const evidence = trustEvidence(manifest);
    if (
      evidence &&
      (!strongest || trustRank[evidence] > trustRank[strongest])
    ) {
      strongest = evidence;
    }
  }
  if (!strongest) return undefined;

  const current = trustEvidence(meta.versions?.[version]);
  if (current && trustRank[current] >= trustRank[strongest]) return undefined;

  return (
    `${meta.name}@${version} was published with ${current ?? "no trust evidence"}, ` +
    `but an earlier version had ${strongest}: possible package takeover.`
  );
}

function hasInstallScript(manifest) {
  return installScriptNames.some((name) => manifest?.scripts?.[name]);
}

/** @param {string} workspaceYaml */
export function minimumReleaseAgeMinutes(workspaceYaml) {
  const match = /^minimumReleaseAge:\s*(\d+)\s*$/m.exec(workspaceYaml ?? "");
  return match ? Number(match[1]) : defaultMinimumReleaseAgeMinutes;
}

/**
 * Checks the change between two commits.
 * @param {object} options
 * @param {string[]} options.changedFiles paths changed between base and head
 * @param {(ref: "base" | "head", path: string) => Promise<string | undefined>} options.readFile
 * @param {(name: string) => Promise<any>} options.fetchPackument full registry metadata
 * @param {Date} [options.now]
 */
export async function evaluate({
  changedFiles,
  readFile,
  fetchPackument,
  now = new Date(),
}) {
  const reasons = [];
  const added = [];

  const allowed = new Set(
    dependencyDirectories.flatMap((dir) => [
      `${dir}/package.json`,
      `${dir}/pnpm-lock.yaml`,
    ]),
  );
  for (const file of changedFiles) {
    if (!allowed.has(file))
      reasons.push(
        `Changes \`${file}\`, which is not a template's package.json or pnpm-lock.yaml.`,
      );
  }
  if (changedFiles.length === 0) reasons.push("Changes no files.");

  const packumentCache = new Map();
  const packument = (name) => {
    if (!packumentCache.has(name))
      packumentCache.set(name, fetchPackument(name));
    return packumentCache.get(name);
  };

  for (const dir of dependencyDirectories) {
    const manifestPath = `${dir}/package.json`;
    if (changedFiles.includes(manifestPath)) {
      const [base, head] = await Promise.all([
        readFile("base", manifestPath),
        readFile("head", manifestPath),
      ]);
      if (base === undefined || head === undefined) {
        reasons.push(`\`${manifestPath}\` is added or deleted.`);
      } else {
        reasons.push(
          ...compareManifests(JSON.parse(base), JSON.parse(head), manifestPath),
        );
      }
    }

    const lockfilePath = `${dir}/pnpm-lock.yaml`;
    if (!changedFiles.includes(lockfilePath)) continue;

    const [baseLock, headLock, workspace] = await Promise.all([
      readFile("base", lockfilePath),
      readFile("head", lockfilePath),
      readFile("base", `${dir}/pnpm-workspace.yaml`),
    ]);
    if (baseLock === undefined || headLock === undefined) {
      reasons.push(`\`${lockfilePath}\` is added or deleted.`);
      continue;
    }

    const before = parseLockfilePackages(baseLock);
    const after = parseLockfilePackages(headLock);
    const minAgeMinutes = minimumReleaseAgeMinutes(workspace);

    for (const [name, versions] of after) {
      const previous = before.get(name);
      for (const version of versions) {
        if (previous?.has(version)) continue;

        if (!previous) {
          reasons.push(
            `${lockfilePath} adds a new package, \`${name}@${version}\`.`,
          );
          continue;
        }
        if (!semverPattern.test(version)) {
          reasons.push(
            `${lockfilePath}: \`${name}@${version}\` does not come from the registry.`,
          );
          continue;
        }

        added.push(`${name}@${version}`);
        const meta = await packument(name);
        const manifest = meta.versions?.[version];
        if (!manifest) {
          reasons.push(`\`${name}@${version}\` is not in the registry.`);
          continue;
        }

        if (!name.startsWith(firstPartyScope)) {
          const ageMinutes = (now - new Date(meta.time?.[version])) / 60_000;
          if (!(ageMinutes >= minAgeMinutes)) {
            reasons.push(
              `\`${name}@${version}\` is younger than ${dir}'s minimumReleaseAge (${minAgeMinutes} minutes).`,
            );
          }
        }

        const downgrade = trustDowngrade(meta, version);
        if (downgrade) reasons.push(downgrade);

        const hadScript = [...previous].some((v) =>
          hasInstallScript(meta.versions?.[v]),
        );
        if (hasInstallScript(manifest) && !hadScript) {
          reasons.push(`\`${name}@${version}\` adds an install script.`);
        }
      }
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons: [...new Set(reasons)],
    added: [...new Set(added)].sort(),
  };
}

export function report({ eligible, reasons, added }) {
  const lines = ["## Dependency gate", ""];
  lines.push(
    eligible
      ? "Eligible to merge without a person once the required checks pass."
      : "Needs a person to review it:",
  );
  for (const reason of reasons) lines.push(`- ${reason}`);
  if (added.length > 0) {
    lines.push(
      "",
      `<details><summary>${added.length} new versions checked</summary>`,
      "",
    );
    for (const pkg of added) lines.push(`- \`${pkg}\``);
    lines.push("", "</details>");
  }
  return `${lines.join("\n")}\n`;
}

async function git(...args) {
  const { stdout } = await execFileAsync("git", args, {
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      head: { type: "string" },
      summary: { type: "string" },
    },
  });
  if (!values.base || !values.head)
    throw new Error("Pass --base and --head commits.");
  const shaPattern = /^[0-9a-f]{40}$/;
  if (!shaPattern.test(values.base) || !shaPattern.test(values.head)) {
    throw new Error("--base and --head must be full commit SHAs.");
  }

  const mergeBase = (await git("merge-base", values.base, values.head)).trim();
  const changedFiles = (
    await git("diff", "--name-only", "--no-renames", mergeBase, values.head)
  )
    .split("\n")
    .filter(Boolean);

  const refs = { base: mergeBase, head: values.head };
  const readFile = async (ref, file) => {
    try {
      return await git("show", `${refs[ref]}:${file}`);
    } catch {
      return undefined;
    }
  };

  const fetchPackument = async (name) => {
    const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}`;
    const response = await fetch(url, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json();
  };

  const result = await evaluate({ changedFiles, readFile, fetchPackument });
  const markdown = report(result);
  process.stdout.write(markdown);
  if (values.summary) await appendFile(values.summary, markdown);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(
      process.env.GITHUB_OUTPUT,
      `eligible=${result.eligible}\n`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
