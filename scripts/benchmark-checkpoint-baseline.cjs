// Historical checkpoints depend on modules that have moved or changed their contracts.
// Transpile the benchmark's pinned revision into its own disposable directory, never into out/.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");

module.exports = function stageBaseline(directory, commit, { worker = false, prototype } = {}) {
  fs.mkdirSync(directory);
  const measured = ["changeTracker"];
  if (worker) measured.push("checkpointCapture", "checkpointCaptureHost", "checkpointWorker");
  const dependencies = [
    "checkpointHistory", "operationLocks", "workflowUi", "contextInspector",
    "gitSnapshots", "workspaceFiles", "boundedProcess",
  ];
  for (const name of [...measured, ...dependencies]) {
    const file = `${name}.ts`;
    const source = prototype && measured.includes(name)
      ? fs.readFileSync(path.join(prototype, file), "utf8")
      : execFileSync("git", ["show", `${commit}:src/${file}`], { cwd: path.resolve(__dirname, ".."), encoding: "utf8" });
    const { code } = transformSync(source, { loader: "ts", format: "cjs", target: "es2022" });
    fs.writeFileSync(path.join(directory, `${name}.js`), code);
  }
  const { WorkspaceChangeTracker } = require(path.join(directory, "changeTracker.js"));
  const pool = worker && require(path.join(directory, "checkpointCaptureHost.js")).checkpointCaptureWorker;
  return { WorkspaceChangeTracker, close: () => pool && pool.close() };
};
