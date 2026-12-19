import assert from "node:assert/strict";
import { EditPlan } from "../workflows/editProposals";

const first = { path: "a.ts", original: "a\nkeep\nb\n", replacement: "A\nkeep\nB\n" };
const same = { path: "b.ts", original: "same", replacement: "same" };
const last = { path: "c.ts", original: "old\r\n", replacement: "new\r\n" };

test("a plan matches each selected hunk to its original file, skipping unchanged files", async () => {
  const plan = new EditPlan([first, same, last]);
  assert.deepEqual(plan.targets, [first, last]);
  assert.deepEqual(
    plan.hunks.map(({ id }) => id),
    ["0:h0", "0:h1", "2:h0"],
  );
  const selection = ["2:h0", "0:h1"];
  const shown: { target: typeof first; text: string }[] = [];
  await plan.preview(selection, async (target, text) => {
    shown.push({ target, text });
  });
  assert.deepEqual(shown, [
    { target: first, text: "a\nkeep\nB\n" },
    { target: last, text: "new\r\n" },
  ]);
  assert.deepEqual(plan.previewed(selection), shown);
  selection.pop();
  assert.throws(() => plan.previewed(selection), /Preview/);
  assert.throws(() => new EditPlan([same]), /no changes/);
  assert.throws(() => new EditPlan([first, { original: "a", replacement: "A" }]), /require a path/);
});

test("a failed second diff invalidates the old preview and the incomplete replacement", async () => {
  const plan = new EditPlan([first, last]);
  await plan.preview(["0:h0"], async () => {});
  await assert.rejects(
    plan.preview(undefined, async (target) => {
      if (target === last) throw new Error("Cannot open diff");
    }),
    /Cannot open diff/,
  );
  assert.throws(() => plan.previewed(["0:h0"]), /Preview/);
  assert.throws(() => plan.previewed(undefined), /Preview/);
  await plan.preview(undefined, async () => {});
  assert.throws(() => plan.previewed(["0:h0", "0:h1", "1:h0"]), /Preview/);
  assert.deepEqual(
    plan.previewed(undefined).map(({ text }) => text),
    [first.replacement, last.replacement],
  );
});

test("disposal during the first diff blocks the other diffs and Apply", async () => {
  const plan = new EditPlan([first, last]);
  let shown = 0;
  await assert.rejects(
    plan.preview(undefined, async () => {
      shown++;
      plan.dispose();
    }),
    /expired/,
  );
  assert.equal(shown, 1);
  assert.throws(() => plan.previewed(undefined), /expired/);
});

test("reject invalid selections before opening any diffs", async () => {
  const plan = new EditPlan([first, last]);
  const show = vi.fn(async () => {});
  for (const ids of [[], ["0:h0", "0:h0"], ["0:h0", "1:unknown"]]) {
    await assert.rejects(plan.preview(ids, show), /Invalid hunk selection/);
  }
  assert.equal(show.mock.calls.length, 0);
});
