import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    alias: {
      // The real `obsidian` package is types only; tests get a small stand-in.
      obsidian: path.resolve(__dirname, "test/__mocks__/obsidian.ts"),
    },
  },
});
