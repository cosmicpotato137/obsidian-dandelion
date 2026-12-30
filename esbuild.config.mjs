import esbuild from "esbuild";
import process from "node:process";
import { builtinModules } from "node:module";

// `node esbuild.config.mjs` watches and rebuilds main.js with an inline source map;
// `node esbuild.config.mjs production` builds it once, minified.
const production = process.argv[2] === "production";

const context = await esbuild.context({
  banner: {
    js: "/* Dandelion: an Obsidian port of quartz-graph-view. Bundled with esbuild; see the repository for the source. */",
  },
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/*",
    "@lezer/*",
    ...builtinModules,
    ...builtinModules.map((m) => `node:${m}`),
  ],
  // The ribbon icon, src/icon.svg, is bundled as its text.
  loader: { ".svg": "text" },
  format: "cjs",
  target: "es2022",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  minify: production,
  treeShaking: true,
  outfile: "main.js",
});

if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
