import { defineConfig } from "@usehercules/vite-tanstack";

// The plugins, path aliases, dependency pre-bundling and dev server settings
// all come from @usehercules/vite-tanstack. To extend them, pass options:
//   defineConfig({ ..., vite: { build: { sourcemap: true } }, prebundle: ["lodash/debounce"] })
export default defineConfig({
  // The backend is Olympus: its functions are in olympus/, imported as `@/olympus`.
  convexDir: false,
  olympusDir: "olympus",
});
