// Runs `pnpm audit` on every template and on .github/e2e and writes one
// Markdown report of the open advisories.
//
//   node .github/scripts/audit-report.mjs --output <file>
//
// Writes `count=<n>` to $GITHUB_OUTPUT when that is set. The weekly
// dependency-audit workflow files the report as an issue, so an advisory that
// Dependabot cannot fix on its own (a version pinned by another package, for
// example) does not sit unnoticed.

import { execFile } from "node:child_process";
import { appendFile, writeFile } from "node:fs/promises";
import { parseArgs, promisify } from "node:util";
import { fileURLToPath } from "node:url";

import { dependencyDirectories } from "./dependency-gate.mjs";

const execFileAsync = promisify(execFile);

const severityOrder = ["critical", "high", "moderate", "low", "info"];

/** @param {Record<string, any>} audit `pnpm audit --json` output */
export function advisoriesOf(audit) {
  return Object.values(audit.advisories ?? {}).map((advisory) => ({
    id: advisory.github_advisory_id ?? String(advisory.id),
    severity: advisory.severity,
    module: advisory.module_name,
    vulnerable: advisory.vulnerable_versions,
    patched: advisory.patched_versions,
    title: advisory.title,
    url: advisory.url,
    paths: [
      ...new Set(advisory.findings?.flatMap((finding) => finding.paths) ?? []),
    ],
  }));
}

export function report(byDirectory) {
  const lines = [
    "Open security advisories in the templates' dependencies, from the weekly `pnpm audit`.",
    "Dependabot fixes most within its own pull requests; the ones listed here are still open.",
    "",
  ];
  let count = 0;

  for (const [dir, advisories] of byDirectory) {
    if (advisories.length === 0) continue;
    count += advisories.length;
    lines.push(
      `## \`${dir}\``,
      "",
      "| Severity | Package | Vulnerable | Fixed in | Advisory | Via |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    const sorted = [...advisories].sort(
      (a, b) =>
        severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
    );
    for (const a of sorted) {
      const via = a.paths[0]
        ? `\`${a.paths[0]}\`${a.paths.length > 1 ? ` and ${a.paths.length - 1} more` : ""}`
        : "";
      lines.push(
        `| ${a.severity} | \`${a.module}\` | \`${a.vulnerable}\` | \`${a.patched}\` | [${a.id}](${a.url}) | ${via} |`,
      );
    }
    lines.push("");
  }

  return { count, markdown: `${lines.join("\n")}\n` };
}

/**
 * Reads `pnpm audit --json` output. A failed audit (the registry is down, for
 * example) prints JSON too, with `error` and no `advisories`; that throws, so
 * an audit that checked nothing never closes the issue as clean.
 *
 * @param {string} dir
 * @param {string} stdout
 */
export function parseAudit(dir, stdout) {
  let audit;
  try {
    audit = JSON.parse(stdout);
  } catch {
    throw new Error(`pnpm audit in ${dir} printed no JSON:\n${stdout}`);
  }
  if (
    audit?.error ||
    typeof audit?.advisories !== "object" ||
    audit.advisories === null
  ) {
    const reason = audit?.error
      ? JSON.stringify(audit.error)
      : "no advisories field";
    throw new Error(`pnpm audit in ${dir} failed: ${reason}`);
  }
  return audit;
}

async function audit(dir) {
  try {
    const { stdout } = await execFileAsync("pnpm", ["audit", "--json"], {
      cwd: dir,
      maxBuffer: 64 * 1024 * 1024,
    });
    return parseAudit(dir, stdout);
  } catch (error) {
    // pnpm audit exits non-zero when it finds advisories; its JSON is still on stdout.
    if (typeof error.stdout === "string" && error.stdout.trim())
      return parseAudit(dir, error.stdout);
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: "string" } } });
  if (!values.output) throw new Error("Pass --output <file>.");

  const byDirectory = [];
  for (const dir of dependencyDirectories) {
    byDirectory.push([dir, advisoriesOf(await audit(dir))]);
  }

  const { count, markdown } = report(byDirectory);
  await writeFile(values.output, markdown);
  process.stdout.write(markdown);
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, `count=${count}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
