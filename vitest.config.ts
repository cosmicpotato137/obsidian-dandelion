import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import path from "node:path";

export default defineConfig({
  plugins: [
    {
      // An imported .svg is its text, as esbuild's text loader makes it in the build (Vite would
      // otherwise give its URL).
      name: "svg-text",
      enforce: "pre",
      load(id) {
        if (!id.endsWith(".svg")) return null;
        return `export default ${JSON.stringify(readFileSync(id, "utf8"))};`;
      },
    },
  ],
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    alias: {
      // The real `obsidian` package is types only; tests get a small stand-in.
      obsidian: path.resolve(__dirname, "test/__mocks__/obsidian.ts"),
    },
  },
});
