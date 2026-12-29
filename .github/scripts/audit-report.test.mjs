import assert from "node:assert/strict";
import { test } from "node:test";

import { advisoriesOf, parseAudit, report } from "./audit-report.mjs";

test("reads a clean audit as no advisories", () => {
  const audit = parseAudit("react-spa", JSON.stringify({ advisories: {} }));
  assert.deepEqual(advisoriesOf(audit), []);
  assert.equal(report([["react-spa", []]]).count, 0);
});

test("throws when the audit itself failed", () => {
  const failed = JSON.stringify({
    error: { code: "ERR_PNPM_AUDIT_BAD_RESPONSE", message: "fetch failed" },
  });
  assert.throws(() => parseAudit("react-spa", failed), /failed/);
});

test("throws when the output has no advisories field", () => {
  assert.throws(() => parseAudit("react-spa", "{}"), /no advisories field/);
});

test("throws when the output is not JSON", () => {
  assert.throws(() => parseAudit("react-spa", "ECONNREFUSED"), /no JSON/);
});
