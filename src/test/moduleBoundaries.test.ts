import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { installVscodeMock } from "./vscodeMock";

type Node = import("typescript/ast", { with: { "resolution-mode": "import" }}).Node;
type ResolvedModule = import("typescript/sync", { with: { "resolution-mode": "import" }}).ResolvedModule;

const workflows = ["workflows/gitReview", "workflows/editProposals", "workflows/testRepair", "workflows/diagnostics"];
const modules = [
  ...workflows,
  "pi/sessions",
  "pi/runtime",
  "pi/rpc",
  "pi/bridge",
  "workspace/operations",
  "workspace/checkpoints",
  "vscode/chat",
  "vscode/settings",
  "vscode/commands",
  "vscode/views",
];
const owner = (file: string) => modules.find((name) => file.startsWith(`${name}/`));
const hostOnly = new Set([
  "vscode",
  "piRuntime.ts", // PiRuntimeManager
  "sidebar.ts", // PiChatViewProvider
  "editProposalController.ts",
  "conversationController.ts",
  "piRpcClient.ts",
  "piClient.ts",
  "piProcess.ts",
  "piSpawn.ts",
  "rpcFrame.ts",
  "vscodeBridge.ts",
  "vscodeBridgeProtocol.ts",
  "../resources/pi-bridge.ts",
  "@earendil-works/pi-coding-agent",
]);
function forbidden(name: string, target: string): boolean {
  if (name.startsWith("vscode/")) return false;
  if (
    target === "vscode" ||
    target.startsWith("vscode/") ||
    target.startsWith("../resources/") ||
    target.startsWith("@earendil-works/pi-coding-agent")
  )
    return true;
  if (name.startsWith("workflows/")) {
    return hostOnly.has(target) || /^pi\/(runtime|rpc|bridge)\//.test(target);
  }
  if (target.startsWith("workflows/")) return true;
  if (name.startsWith("workspace/")) return target.startsWith("pi/");
  if (name === "pi/sessions") return /^pi\/(runtime|rpc|bridge)\//.test(target);
  return (name === "pi/rpc" || name === "pi/bridge") && /^pi\/(runtime|sessions)\//.test(target);
}

async function dependencies(root = path.resolve("src"), fixtureFiles?: string[]) {
  const { API, ModuleKind, ModuleResolutionKind } = await import("typescript/sync");
  const ast = await import("typescript/ast");
  using api = new API();
  const { fileNames, options } = api.parseConfigFile("tsconfig.json");
  assert.equal(options.module, ModuleKind.Node16);
  assert.equal(options.moduleResolution, ModuleResolutionKind.Node16);
  const relative = (file: string) => path.relative(root, file).split(path.sep).join("/");
  const files = (fixtureFiles ?? fileNames).filter((file) => !relative(file).startsWith("test/"));
  using program = api.createProgram(files, { ...options, rootDir: root });
  using resolver = api.createModuleResolver(options);
  const graph = new Map<string, string[]>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    assert(source, file);
    const targets: string[] = [];
    const from = relative(file);
    graph.set(from, targets);
    function add(name: string, resolved: ResolvedModule | undefined) {
      if (owner(from) && name.startsWith(".")) assert(resolved, `Unresolved import: ${from} -> ${name}`);
      targets.push(resolved && !resolved.isExternalLibraryImport ? relative(resolved.resolvedFileName) : name);
    }
    // TypeScript includes type-only imports, re-exports and literal import() expressions here.
    for (const specifier of source.imports) {
      assert(ast.isStringLiteralLikeNode(specifier));
      add(specifier.text, program.getResolvedModuleFromModuleSpecifier(specifier));
    }
    // Plain CommonJS require() calls in .ts files are not in source.imports.
    source.forEachChild(function visit(node: Node) {
      if (ast.isCallExpression(node)) {
        const isRequire = ast.isIdentifier(node.expression) && node.expression.text === "require";
        if (isRequire || node.expression.kind === ast.SyntaxKind.ImportKeyword) {
          const [arg] = node.arguments;
          assert(arg && ast.isStringLiteralLikeNode(arg), `Computed module load: ${from}`);
          if (isRequire) {
            add(arg.text, resolver.resolveModuleName(arg.text, path.dirname(file), ModuleKind.CommonJS).resolvedModule);
          }
        }
      }
      node.forEachChild(visit);
    });
  }
  return graph;
}

function checkBoundaries(graph: Map<string, string[]>) {
  for (const [source, targets] of graph) {
    for (const target of targets) {
      const name = owner(target);
      if (name && name !== owner(source) && target !== `${name}/index.ts`) {
        assert.fail(`Private import: ${source} -> ${target}`);
      }
    }
  }

  const checked = new Set<string>();
  function visit(name: string, ancestors: string[]) {
    if (checked.has(name)) return;
    const chain = [...ancestors, name];
    assert(!ancestors.includes(name), `Module cycle: ${chain.join(" -> ")}`);
    const files = new Set([...graph.keys()].filter((file) => owner(file) === name));
    assert(files.has(`${name}/index.ts`), `Missing ${name}/index.ts`);
    // The set is also a queue: follow each helper or barrel once per module.
    for (const source of files) {
      for (const target of graph.get(source) ?? []) {
        if (forbidden(name, target)) {
          const group = workflows.includes(name) ? "workflow" : name;
          assert.fail(`Forbidden ${group} dependency: ${source} -> ${target}`);
        }
        const next = owner(target);
        if (next && next !== name) visit(next, chain);
        files.add(target);
      }
    }
    checked.add(name);
  }
  for (const name of modules) visit(name, []);
}

test("production imports respect workflow and VS Code adapter boundaries", async () => {
  const graph = await dependencies();
  checkBoundaries(graph);
  for (const name of modules) {
    const entry = `${name}/index.ts`;
    assert(
      [...graph].some(([file, targets]) => owner(file) !== name && targets.includes(entry)),
      `Unused ${entry}`,
    );
  }
});

test("the extension loads a callable API from all 14 module entries, not just type declarations", () => {
  const entries = ["pi", "workflows", "workspace", "vscode"].flatMap((group) =>
    readdirSync(path.resolve("src", group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => group + "/" + entry.name),
  );
  assert.equal(entries.length, 14);
  assert.deepEqual(entries.sort(), [...modules].sort());
  const mock = installVscodeMock();
  try {
    require("../extension");
    for (const name of entries) {
      const entry = require.resolve("../" + name);
      const loaded = require.cache[entry];
      assert(loaded, `No runtime consumer for ${name}`);
      assert(
        Object.values(loaded.exports).some((value) => typeof value === "function"),
        `Empty API: ${name}`,
      );
    }
  } finally {
    mock.restore();
  }
});

async function fixture(overrides: Record<string, string> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "pi-boundaries-"));
  try {
    const files = {
      ...Object.fromEntries(modules.map((name) => [`${name}/index.ts`, "export const api = 1;"])),
      "workflows/editProposals/index.ts": 'export type { EditProposalInput } from "./plan";',
      "workflows/editProposals/plan.ts": "export type EditProposalInput = { label: string };",
      "conversationController.ts": 'import type { EditProposalInput } from "./workflows/editProposals";',
      "workflows/gitReview/index.ts": 'export { review, type Finding } from "./review.js";',
      "workflows/gitReview/review.ts": "export const review = 1; export type Finding = string;",
      "vscode/commands/index.ts": 'import { review } from "../../workflows/gitReview";',
      "vscode/views/index.ts": 'import type { Finding } from "../../workflows/gitReview/index.js";',
      "extension.ts": 'import "./vscode/commands"; import "./vscode/views"; import "./sidebar";',
      "sidebar.ts": 'import "vscode"; import "./legacyHelper";',
      "legacyHelper.ts": 'import "./sidebar";',
      "test/internal.ts": 'import "../workflows/gitReview/review";',
      ...overrides,
    };
    const roots: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(root, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, text);
      roots.push(target);
    }
    return await dependencies(root, roots);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("Node16 resolves value and type imports to the public API and its re-export to the private file", async () => {
  const graph = await fixture();
  assert.deepEqual(graph.get("vscode/commands/index.ts"), ["workflows/gitReview/index.ts"]);
  assert.deepEqual(graph.get("vscode/views/index.ts"), ["workflows/gitReview/index.ts"]);
  assert.deepEqual(graph.get("workflows/gitReview/index.ts"), ["workflows/gitReview/review.ts"]);
  assert.deepEqual(graph.get("conversationController.ts"), ["workflows/editProposals/index.ts"]);
  checkBoundaries(graph);
});

test.each([
  'import type { EditProposalInput } from "./workflows/editProposals/plan";',
  'import type { Finding } from "./workflows/gitReview/review";',
  'export * from "./workflows/gitReview/review.js";',
  'const review = import("./workflows/gitReview/review.js");',
  'const review = require("./workflows/gitReview/review");',
])("production code cannot bypass the public API: %s", async (code) => {
  const graph = await fixture({ "legacy.ts": code });
  assert.throws(() => checkBoundaries(graph), /Private import: legacy.ts/);
});

test("a cycle between adapter modules through a helper is forbidden", async () => {
  const graph = await fixture({
    "vscode/commands/index.ts": 'import "../../helper";',
    "helper.ts": 'export * from "./vscode/views";',
    "vscode/views/other.ts": 'import type {} from "../commands";',
  });
  assert.throws(() => checkBoundaries(graph), /Module cycle/);
});

test("workflows cannot form a cycle through their public APIs", async () => {
  const graph = await fixture({
    "workflows/gitReview/helper.ts": 'import type { EditProposalInput } from "../editProposals";',
    "workflows/editProposals/helper.ts": 'import type { Finding } from "../gitReview";',
  });
  assert.throws(() => checkBoundaries(graph), /Module cycle/);
});

test("a missing module cannot silently drop out of the graph", async () => {
  const graph = await fixture();
  graph.delete("pi/sessions/index.ts");
  assert.throws(() => checkBoundaries(graph), /Missing pi\/sessions/);
});

test.each(["import(path)", "require(path)"])("reject computed module loads: %s", async (code) => {
  await assert.rejects(fixture({ "pi/sessions/helper.ts": code }), /Computed module load/);
});

test.each([
  ["pi/sessions", "vscode"],
  ["pi/sessions", "pi/runtime"],
  ["pi/runtime", "workflows/diagnostics"],
  ["pi/rpc", "pi/sessions"],
  ["pi/bridge", "pi/runtime"],
  ["workspace/checkpoints", "pi/sessions"],
  ["workspace/operations", "workflows/gitReview"],
  ["workflows/gitReview", "pi/rpc"],
])("reject %s -> %s even through shared code", async (name, target) => {
  assert(forbidden(name, target === "vscode" ? target : `${target}/index.ts`));
  assert(modules.includes(name));
  const graph = await fixture({
    [`${name}/helper.ts`]: 'import "../../shared";',
    "shared.ts": target === "vscode" ? 'import "vscode";' : `export * from "./${target}";`,
    [`${target}/index.ts`]: "export const value = 1;",
  });
  assert.throws(() => checkBoundaries(graph), /Forbidden/);
});

test.each(workflows)("%s cannot import VS Code types", async (workflow) => {
  const graph = await fixture({ [`${workflow}/helper.ts`]: 'import type * as vscode from "vscode";' });
  assert.throws(() => checkBoundaries(graph), /Forbidden workflow dependency/);
});

describe.each(workflows)("%s", (workflow) => {
  test.each([
    "piRuntime",
    "sidebar",
    "piRpcClient",
    "vscodeBridge",
    "vscode/views/index",
    "editProposalController",
    "conversationController",
  ])("cannot reach %s through a helper and an aliased re-export", async (implementation) => {
    const graph = await fixture({
      [`${workflow}/helper.ts`]: 'import type { Alias } from "../../shared";',
      "shared.ts": 'export * from "./barrel";',
      "barrel.ts": `export type { Hidden as Alias } from "./${implementation}";`,
      [`${implementation}.ts`]: "export class Hidden {}",
    });
    assert.throws(() => checkBoundaries(graph), /Forbidden workflow dependency/);
  });
});
