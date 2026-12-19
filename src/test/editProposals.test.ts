import assert from "node:assert/strict";
import path from "node:path";
import { EditProposalWorkflow } from "../workflows/editProposals";

const root = process.cwd();
const otherRoot = path.join(root, "other");

test("conversations isolate proposals but share the same workspace lock", async () => {
  const create = () =>
    new EditProposalWorkflow(
      () => {},
      () => {},
    );
  const primary = create();
  const auxiliary = create();
  let finish!: () => void;
  const input = { label: "edit", onPreview: async () => {}, onApply: async () => {} };
  const first = primary.add({
    ...input,
    onApply: () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  });
  const second = auxiliary.add(input);
  await primary.handleLockedAction(first, "preview", root);
  await auxiliary.handleLockedAction(second, "preview", root);
  await assert.rejects(auxiliary.handleLockedAction(first, "apply", root), /no longer available/);
  const applying = primary.handleLockedAction(first, "apply", root);
  try {
    assert.equal(auxiliary.isBusy, false);
    await assert.rejects(auxiliary.handleLockedAction(second, "apply", root), /Wait for edit proposal action/);
    assert.equal(auxiliary.states[0]?.status, "previewed");
  } finally {
    finish();
    await applying;
  }
  primary.clear();
  await auxiliary.handleLockedAction(second, "apply", root);
  assert.equal(auxiliary.states[0]?.status, "applied");
});

test("edit proposals retain content until terminal state and reject concurrent actions", async () => {
  let finishApply: (() => void) | undefined;
  let disposed = 0;
  const changes: string[][] = [];
  const store = new EditProposalWorkflow(
    () => changes.push(store.states.map((proposal) => proposal.status)),
    () => {},
  );
  const id = store.add({
    label: "src/app.ts:1-2",
    onPreview: async () => {},
    onApply: () =>
      new Promise<void>((resolve) => {
        finishApply = resolve;
      }),
    onDispose: () => {
      disposed += 1;
    },
  });

  await assert.rejects(store.handleLockedAction(id, "apply", root), /Preview the edit/);
  await store.handleLockedAction(id, "preview", root);
  assert.equal(store.states[0]?.status, "previewed");
  assert.equal(disposed, 0);

  const applying = store.handleLockedAction(id, "apply", root);
  assert.equal(store.states[0]?.status, "applying");
  await assert.rejects(store.handleLockedAction(id, "reject", otherRoot), /Wait for the current applying/);
  finishApply?.();
  await applying;

  assert.equal(store.states[0]?.status, "applied");
  assert.equal(disposed, 1);
  store.clear();
  assert.equal(disposed, 1);
  assert.equal(store.states.length, 0);
  assert.equal(
    changes.some((statuses) => statuses.includes("applying")),
    true,
  );
});

test("applies are serialized across separate live proposals", async () => {
  let finishFirstApply: (() => void) | undefined;
  const store = new EditProposalWorkflow(
    () => {},
    () => {},
  );
  const first = store.add({
    label: "src/app.ts:1",
    onPreview: async () => {},
    onApply: () =>
      new Promise<void>((resolve) => {
        finishFirstApply = resolve;
      }),
  });
  const second = store.add({
    label: "src/app.ts:2",
    onPreview: async () => {},
    onApply: async () => {},
  });
  await store.handleLockedAction(first, "preview", root);
  await store.handleLockedAction(second, "preview", otherRoot);

  const applying = store.handleLockedAction(first, "apply", root);
  await assert.rejects(store.handleLockedAction(second, "apply", otherRoot), /current edit Apply operation/);
  assert.equal(store.states.find((proposal) => proposal.id === second)?.status, "previewed");

  finishFirstApply?.();
  await applying;
  await store.handleLockedAction(second, "apply", otherRoot);
  assert.equal(store.states.find((proposal) => proposal.id === second)?.status, "applied");
});

test("failed Apply releases serialization so another previewed proposal can Apply", async () => {
  let failFirstApply!: (error: Error) => void;
  let finishSecondApply!: () => void;
  let disposed = 0;
  const notices: { message: string; level: string }[] = [];
  const store = new EditProposalWorkflow(
    () => {},
    (message, level) => notices.push({ message, level }),
  );
  const first = store.add({
    label: "src/app.ts:1",
    onPreview: async () => {},
    onApply: () =>
      new Promise<void>((_resolve, reject) => {
        failFirstApply = reject;
      }),
    onDispose: () => {
      disposed += 1;
    },
  });
  const second = store.add({
    label: "src/app.ts:2",
    onPreview: async () => {},
    onApply: () =>
      new Promise<void>((resolve) => {
        finishSecondApply = resolve;
      }),
  });
  await store.handleLockedAction(first, "preview", root);
  await store.handleLockedAction(second, "preview", otherRoot);

  const firstApply = store.handleLockedAction(first, "apply", root);
  await assert.rejects(store.handleLockedAction(second, "apply", otherRoot), /current edit Apply operation/);
  failFirstApply(new Error("I/O failure"));
  await firstApply;

  assert.equal(store.states.find((proposal) => proposal.id === first)?.status, "failed");
  assert.equal(store.states.find((proposal) => proposal.id === first)?.error, "I/O failure");
  assert.equal(disposed, 0);
  assert.deepEqual(notices, [{ message: "I/O failure", level: "error" }]);
  await assert.rejects(store.handleLockedAction(first, "apply", root), /Preview the edit/);

  const secondApply = store.handleLockedAction(second, "apply", otherRoot);
  assert.equal(store.states.find((proposal) => proposal.id === second)?.status, "applying");
  finishSecondApply();
  await secondApply;
  assert.equal(store.states.find((proposal) => proposal.id === second)?.status, "applied");
  store.clear();
  assert.equal(disposed, 1);
});

test("ordinary Preview failure retains callbacks for a fresh Preview and Apply", async () => {
  let previews = 0;
  let applies = 0;
  let disposed = 0;
  const notices: { message: string; level: string }[] = [];
  const store = new EditProposalWorkflow(
    () => {},
    (message, level) => notices.push({ message, level }),
  );
  const id = store.add({
    label: "src/app.ts:1",
    onPreview: async () => {
      previews += 1;
      if (previews === 1) throw new Error("Preview unavailable.");
    },
    onApply: async () => {
      applies += 1;
    },
    onDispose: () => {
      disposed += 1;
    },
  });

  await store.handleLockedAction(id, "preview", root);

  assert.equal(store.states[0]?.status, "failed");
  assert.equal(store.states[0]?.error, "Preview unavailable.");
  assert.equal(disposed, 0);
  assert.deepEqual(notices, [{ message: "Preview unavailable.", level: "error" }]);
  await assert.rejects(store.handleLockedAction(id, "apply", root), /Preview the edit/);
  assert.equal(applies, 0);

  await store.handleLockedAction(id, "preview", root);
  assert.equal(previews, 2);
  assert.equal(store.states[0]?.status, "previewed");
  assert.equal(store.states[0]?.error, undefined);
  assert.equal(disposed, 0);
  await store.handleLockedAction(id, "apply", root);
  assert.equal(applies, 1);
  assert.equal(store.states[0]?.status, "applied");
  assert.equal(disposed, 1);
  store.clear();
  assert.equal(disposed, 1);
});

test("stale Apply fails once and releases retained callbacks once without awaiting disposal", async () => {
  let applies = 0;
  let disposed = 0;
  let finishDisposal!: () => void;
  const notices: { message: string; level: string }[] = [];
  const message = "The document changed; regenerate the edit.";
  const store = new EditProposalWorkflow(
    () => {},
    (message, level) => notices.push({ message, level }),
  );
  const id = store.add({
    label: "src/app.ts:1",
    onPreview: async () => {},
    onApply: async () => {
      applies += 1;
      throw new Error(message);
    },
    onDispose: () => {
      disposed += 1;
      return new Promise<void>((resolve) => {
        finishDisposal = resolve;
      });
    },
  });
  await store.handleLockedAction(id, "preview", root);
  await store.handleLockedAction(id, "apply", root);

  assert.equal(store.states[0]?.status, "stale");
  assert.equal(store.states[0]?.error, message);
  assert.equal(applies, 1);
  assert.equal(disposed, 1);
  assert.deepEqual(notices, [{ message, level: "error" }]);
  for (const action of ["preview", "apply", "reject"] as const) {
    await assert.rejects(store.handleLockedAction(id, action, root), /already stale/);
  }
  store.clear();
  finishDisposal();
  assert.equal(applies, 1);
  assert.equal(disposed, 1);
  assert.deepEqual(notices, [{ message, level: "error" }]);
});

test("terminal proposals release callbacks and retain only bounded lightweight states", async () => {
  let disposed = 0;
  const store = new EditProposalWorkflow(
    () => {},
    () => {},
  );

  for (let index = 0; index < 25; index += 1) {
    const id = store.add({
      label: `src/app.ts:${index + 1}`,
      onPreview: async () => {},
      onApply: async () => {},
      onDispose: () => {
        disposed += 1;
      },
    });
    await store.handleLockedAction(id, "reject", otherRoot);
  }

  assert.equal(disposed, 25);
  assert.equal(store.states.length, 20);
  assert.equal(
    store.states.every((proposal) => proposal.status === "rejected"),
    true,
  );
});

test("stale preview failures release retained content and become terminal", async () => {
  let disposed = 0;
  const notices: string[] = [];
  const store = new EditProposalWorkflow(
    () => {},
    (message) => notices.push(message),
  );
  const id = store.add({
    label: "src/app.ts:1",
    onPreview: async () => {
      throw new Error("The document changed; regenerate the edit.");
    },
    onApply: async () => {},
    onDispose: () => {
      disposed += 1;
    },
  });

  await store.handleLockedAction(id, "preview", root);

  assert.equal(store.states[0]?.status, "stale");
  assert.equal(disposed, 1);
  assert.match(notices[0] ?? "", /document changed/);
  await assert.rejects(store.handleLockedAction(id, "preview", root), /already stale/);
});
