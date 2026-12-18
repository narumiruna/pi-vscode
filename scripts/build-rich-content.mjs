import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

await mkdir("out/settings", { recursive: true });
await build({
  entryPoints: ["src/webview/settings.mts"],
  outfile: "out/settings/settings.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome138",
  minify: true,
});
await cp("resources/settings.css", "out/settings/settings.css");

const output = "out/rich-content";
await mkdir(output, { recursive: true });
// esbuild does not replace a previous notice file when a bundle no longer has legal comments.
for (const entry of ["rich-content", "mermaid"]) await rm(`${output}/${entry}.js.LEGAL.txt`, { force: true });
await build({
  entryPoints: ["src/markdown.ts"],
  outfile: "out/markdown.js",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  legalComments: "linked",
});
await build({
  entryPoints: {
    "rich-content": "src/webview/richContent.mts",
    mermaid: "src/webview/mermaid.mts",
  },
  outdir: output,
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome138",
  minify: true,
  legalComments: "linked",
});
await cp("node_modules/katex/dist/fonts", `${output}/fonts`, { recursive: true });
const mathCss = await readFile("node_modules/katex/dist/katex.min.css", "utf8");
const themeCss = await readFile("resources/rich-content.css", "utf8");
await writeFile(`${output}/rich-content.css`, `${mathCss}\n${themeCss}`);
// Preserve the full license texts for bundled packages, including transitive dependencies.
const licenses = [];
const visited = new Set();
async function collect(directory) {
  if (visited.has(directory)) return;
  visited.add(directory);
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
  } catch {
    return;
  }
  for (const name of ["LICENSE", "LICENSE.txt", "LICENSE.md", "license", "license.txt"]) {
    try {
      licenses.push(`${manifest.name}@${manifest.version}\n${await readFile(path.join(directory, name), "utf8")}`);
      break;
    } catch {
      /* Try the next conventional name. */
    }
  }
  try {
    licenses.push(await readFile(path.join(directory, "THIRD_PARTY_NOTICES"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    let parent = directory;
    for (;;) {
      const location = path.join(parent, "node_modules", dependency);
      try {
        await readFile(path.join(location, "package.json"));
        await collect(location);
        break;
      } catch {
        /* Resolve a hoisted dependency. */
      }
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
  }
}
for (const name of ["marked", "katex", "mermaid", "dompurify", "highlight.js"])
  await collect(path.resolve("node_modules", name));
await writeFile(`${output}/THIRD-PARTY-LICENSES.txt`, licenses.join("\n\n---\n\n"));
