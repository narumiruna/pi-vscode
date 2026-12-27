import assert from "node:assert/strict";
import type { GitReviewSnapshot } from "../gitSnapshots";
import { GitReviewWorkflow, type ReviewOperations, type ReviewRecord } from "../workflows/gitReview";

// Deliberately no VS Code mock: the whole workflow must load and run without an Extension Host.
function fixture() {
  const target = { workspace: "/repo", root: "/repo", sessionId: "session", generation: 1 };
  const snapshot: GitReviewSnapshot = {
    repository: { root: target.root, gitDir: "/repo/.git", commonDir: "/repo/.git" },
    revision: { head: null, index: "index" },
    scope: { kind: "staged" },
    files: [{ path: "a.ts", oldPath: "a.ts", status: "M", before: "old", after: "staged" }],
    capturedAt: 1,
    diff: "-old\n+staged",
    identity: "snapshot",
  };
  const finding = { path: "a.ts", side: "after", startLine: 1, endLine: 1, severity: "warning", message: "Bug" };
  const state = {
    text: "staged",
    writable: true,
    approved: true,
    review: undefined as ReviewRecord | undefined,
    response: JSON.stringify({ findings: [finding], incomplete: false }),
  };
  const events: string[] = [];
  const proposeFix = vi.fn();
  const host: ReviewOperations = {
    checkSelection: (current) => assert.equal(current, target),
    checkTarget: (current) => assert.equal(current, target),
    pickScope: async () => assert.fail("The staged shortcut does not prompt for scope"),
    async capture(workspace, scope) {
      assert.equal(workspace, target.workspace);
      assert.deepEqual(scope, snapshot.scope);
      return snapshot;
    },
    showEmpty: async () => assert.fail("Expected a file"),
    async confirm(input, content) {
      assert.equal(input, snapshot);
      assert.deepEqual(JSON.parse(content).files, snapshot.files);
      events.push("inspect");
      return state.approved;
    },
    async checkSnapshot() {
      events.push("check");
    },
    async promptReadOnly(current, prompt) {
      assert.equal(current, target);
      await prompt.preflight(new AbortController().signal);
      prompt.validate?.();
      events.push("prompt");
      await prompt.onResponse(state.response);
    },
    publish(input) {
      events.push("publish");
      state.review = { ...input, id: "review" };
    },
    get: (id) => (state.review?.id === id ? state.review : undefined),
    remove: () => {
      state.review = undefined;
    },
    openDocument: async () =>
      state.writable ? { text: state.text, version: 1, assertCurrent() {}, proposeFix } : undefined,
  };
  const workflow = new GitReviewWorkflow(host);
  return { workflow, events, state, proposeFix, finding, review: () => workflow.review(target, true) };
}

test("staged review inspects before sending and validates before publication and proposal", async () => {
  const { review, workflow, events, state, proposeFix } = fixture();
  state.approved = false;
  await review();
  assert.deepEqual(events, ["inspect"]);
  state.approved = true;
  await review();
  assert.deepEqual(events, ["inspect", "inspect", "check", "check", "prompt", "check", "publish"]);
  assert.ok(state.review);
  state.response = "<<<PI_VSCODE_REPLACEMENT_START>>>\nfixed\n<<<PI_VSCODE_REPLACEMENT_END>>>";
  await workflow.action(state.review.id, 0, true);
  assert.equal(proposeFix.mock.calls.length, 1);
  const [replacement, label, validate] = proposeFix.mock.calls[0] ?? [];
  assert.equal(replacement, "fixed");
  assert.equal(label, "Review fix: a.ts");
  state.text = "unsaved change";
  await assert.rejects(validate(), /changed/);
  state.review = undefined;
  await assert.rejects(validate(), /expired/);
});

test.each(["before", "diverged", "read-only"])("%s findings allow Ask but not Fix", async (reason) => {
  const { review, workflow, events, state, proposeFix, finding } = fixture();
  if (reason === "before") finding.side = "before";
  if (reason === "diverged") state.text = "unsaved change";
  if (reason === "read-only") state.writable = false;
  state.response = JSON.stringify({ findings: [finding], incomplete: false });
  await review();
  assert.ok(state.review);
  await workflow.action(state.review.id, 0, false);
  await assert.rejects(workflow.action(state.review.id, 0, true), /no longer matches/);
  assert.equal(events.filter((event) => event === "prompt").length, 2);
  assert.equal(proposeFix.mock.calls.length, 0);
});

test.each([{ path: "unknown" }, { endLine: 2 }])("invalid finding %o never reaches the view", async (invalid) => {
  const { review, state, finding } = fixture();
  state.response = JSON.stringify({ findings: [{ ...finding, ...invalid }], incomplete: false });
  await assert.rejects(review(), /uncaptured path or invalid captured range/);
  assert.equal(state.review, undefined);
});
