import { defineVitestConfig } from "@usehercules/vite-tanstack/vitest";

// Two projects: "olympus" (the functions in olympus/, run on a local
// olympus-server that the run starts) and "frontend" (jsdom with Testing
// Library). Keep tests hermetic: no real deployments or network calls.
export default defineVitestConfig({
  convexDir: false,
  olympusDir: "olympus",
  olympus: { globalSetup: ["@usehercules/olympus-cli/test/setup"] },
});
