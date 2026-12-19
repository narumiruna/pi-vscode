import assert from "node:assert/strict";
import {
  type DiagnosticRepairOperations,
  diagnosticCandidates,
  diagnosticResults,
  repairDiagnostics,
} from "../workflows/diagnostics";
import { EditPlan, EditProposalWorkflow } from "../workflows/editProposals";

const issue = {
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
  severity: 0,
  source: "ts",
  code: 42,
  message: "wrong type",
};
const paths = ["a.ts", "b.ts"];
const selected = diagnosticCandidates(paths.map((path) => ({ path, diagnostics: [issue, issue] })));
const files = paths.map((path) => ({ path, content: `fixed ${path}\n` }));
const original = { closed: false, version: 1, content: "bad\n" };

test("only bounded, distinct errors and warnings become diagnostic candidates", () => {
  assert.deepEqual(
    selected.map(({ path }) => path),
    paths,
  );
  const candidates = diagnosticCandidates([
    {
      path: "a.ts",
      diagnostics: [
        { ...issue, severity: 2 },
        { ...issue, message: "a".repeat(2_001) },
      ],
    },
    { path: "b.ts", diagnostics: Array.from({ length: 1_001 }, (_, code) => ({ ...issue, severity: 1, code })) },
  ]);
  assert.equal(candidates.length, 1_000);
  assert.ok(candidates.every(({ path }) => path === "b.ts"));
});

test("an absent publication is unverified, an empty one means disappeared, and moved messages remain", () => {
  const originals = diagnosticCandidates([...paths, "c.ts"].map((path) => ({ path, diagnostics: [issue] })));
  const moved = { ...issue, range: { start: { line: 8, character: 0 }, end: { line: 8, character: 3 } } };
  assert.deepEqual(
    diagnosticResults(
      originals,
      new Map([
        ["a.ts", [moved]],
        ["b.ts", []],
      ]),
    ),
    {
      remaining: 1,
      disappeared: 1,
      unverified: 1,
    },
  );
  assert.equal(diagnosticResults(originals, new Map()).unverified, 3);
});

function fixture() {
  const counts = { inspections: 0, requests: 0, proposals: 0 };
  const host: DiagnosticRepairOperations = {
    dirtySource: () => undefined,
    capture: async (_, limit) => {
      assert.equal(limit, 400_003);
      return { ...original, writable: true, diskText: original.content };
    },
    currentSource: () => original,
    currentDiagnostics: () => [issue],
    assertSession: () => {},
    assertTarget: async () => {},
    confirm: async (text, count) => {
      assert.equal(count, 2);
      assert.equal(JSON.parse(text).diagnostics.length, 2);
      counts.inspections++;
      return true;
    },
    promptReadOnly: async ({ validate, onResponse }) => {
      validate();
      counts.requests++;
      await onResponse(JSON.stringify({ files }));
    },
    propose: () => {
      counts.proposals++;
    },
  };
  return { counts, host };
}

test.each(["disk", "read-only", "dirty revision"])(
  "%s mismatch blocks inspection and transmission",
  async (failure) => {
    const { counts, host } = fixture();
    let version = 1;
    host.dirtySource = (path) =>
      failure === "dirty revision" && path === "b.ts" ? { ...original, version } : undefined;
    host.capture = async (path) => {
      if (path === "a.ts") version++;
      return {
        ...original,
        version: path === "b.ts" ? version : 1,
        diskText: failure === "disk" ? "foreign" : original.content,
        writable: failure !== "read-only",
      };
    };
    await assert.rejects(repairDiagnostics(selected, host), /Read-only|Document changed/);
    assert.deepEqual(counts, { inspections: 0, requests: 0, proposals: 0 });
  },
);

test("refusal and stale sources or diagnostics after confirmation cannot authorize a request", async () => {
  const { host, counts } = fixture();
  host.confirm = async () => false;
  await repairDiagnostics(selected, host);
  host.confirm = async () => true;
  host.currentDiagnostics = () => [{ ...issue, code: 43 }];
  await assert.rejects(repairDiagnostics(selected, host), /Selected diagnostics changed/);
  host.currentSource = () => ({ ...original, version: 2 });
  await assert.rejects(repairDiagnostics(selected, host), /Document changed/);
  assert.equal(counts.requests, 0);
});

test("unauthorized paths, duplicate paths and stale responses cannot publish a proposal", async () => {
  const { host, counts } = fixture();
  for (const path of ["a.ts", "not-selected.ts"]) {
    host.promptReadOnly = ({ onResponse }) =>
      onResponse(JSON.stringify({ files: [...files, { path, content: "bad" }] }));
    await assert.rejects(repairDiagnostics(selected, host), /Unknown or duplicate/);
  }
  host.promptReadOnly = async ({ onResponse }) => {
    host.currentSource = () => ({ ...original, closed: true });
    await onResponse(JSON.stringify({ files }));
  };
  await assert.rejects(repairDiagnostics(selected, host), /Document changed/);
  assert.equal(counts.proposals, 0);
});

test("diagnostic targets use the existing EditPlan: partial preview grants nothing; one selected edit applies once", async () => {
  const { host } = fixture();
  const store = new EditProposalWorkflow(
    () => {},
    () => {},
  );
  let id = "";
  const applied: string[] = [];
  host.propose = (_, targets) => {
    assert.deepEqual(
      targets,
      files.map(({ path, content }) => ({ path, replacement: content, original: "bad\n", version: 1 })),
    );
    const plan = new EditPlan(targets);
    id = store.add({
      label: "Diagnostics",
      hunks: plan.hunks,
      onPreview: (ids) =>
        plan.preview(ids, async (target) => {
          if (target.path === "b.ts") throw new Error("second diff failed");
        }),
      onApply: async (ids) => {
        for (const edit of plan.previewed(ids)) applied.push(edit.text);
      },
      onDispose: () => plan.dispose(),
    });
  };
  await repairDiagnostics(selected, host);
  const action = (kind: "preview" | "apply") => store.handleLockedAction(id, kind, "/workspace");
  await action("preview");
  await assert.rejects(action("apply"), /Preview/);
  assert.equal(applied.length, 0);
  store.select(id, [store.hunkChoices(id)[0].id]);
  await action("preview");
  await action("apply");
  await assert.rejects(action("apply"), /already applied/);
  assert.deepEqual(applied, ["fixed a.ts\n"]);
});
