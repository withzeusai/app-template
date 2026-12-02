import { defineVitestConfig } from "@usehercules/vite-tanstack/vitest";

// Two projects: "backend" (the functions in backend/, run on a local
// olympus-server that the run starts) and "frontend" (jsdom with Testing
// Library). Keep tests hermetic: no real deployments or network calls.
export default defineVitestConfig({
  convexDir: false,
  backendDir: "backend",
});
