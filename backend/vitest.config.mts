import { defineConfig } from "vitest/config";

export default defineConfig({
  // The first run downloads a MongoDB binary, which can take a while.
  test: { include: ["tests/**/*.test.ts"], hookTimeout: 180_000 },
});
