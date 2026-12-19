import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CheckpointTracker } from "../workspace/checkpoints";
import { hasOperation } from "../workspace/operations";

class FixtureTracker extends CheckpointTracker {
  public restoreBoth(change: string): void {
    this.restore(this.previewFile(change).checkpointId, ["first", "second"]);
  }

  public before(change: string): string {
    return this.previewFile(change).before;
  }
}

test("checkpoint accounting checks trust and each selected file and retains recovery after a partial restore", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pi-checkpoint-restore-")));
  const first = path.join(root, "first");
  const second = path.join(root, "second");
  let trusted = false;
  const tracker = new FixtureTracker({
    fileUri: (absolute) => absolute,
    observeEditorChanges: () => ({ paths: new Set(), ambiguous: false, collectDirty() {}, dispose() {} }),
    isDirtyFile: () => false,
    requireTrustedFile() {
      if (!trusted) throw new Error("Untrusted");
    },
    restoreFile(absolute, before, after) {
      assert.equal(hasOperation(root), true);
      assert.equal(absolute, first);
      assert.equal(readFileSync(absolute, "utf8"), after);
      writeFileSync(absolute, before);
      writeFileSync(second, "external change");
    },
    clearPreviews() {},
    onInvalidate() {},
  });
  try {
    writeFileSync(first, "first before");
    writeFileSync(second, "second before");
    await tracker.startRequest(root, "session");
    tracker.observe({ kind: "write", path: "first", content: "first after" });
    tracker.observe({ kind: "edit", path: "second", edits: [{ oldText: "before", newText: "after" }] });
    writeFileSync(first, "first after");
    writeFileSync(second, "second after");
    const changes = await tracker.finishRequest();
    assert.deepEqual(
      changes?.map(({ label }) => label),
      ["first", "second"],
    );
    const id = changes?.[1]?.id;
    assert.ok(id);
    assert.throws(() => tracker.restoreBoth(id), /Untrusted/);
    assert.equal(readFileSync(first, "utf8"), "first after");
    trusted = true;
    assert.throws(() => tracker.restoreBoth(id), /Reverted: first.*stale/);
    assert.equal(hasOperation(root), false);
    assert.equal(readFileSync(first, "utf8"), "first before");
    assert.equal(readFileSync(second, "utf8"), "external change");
    assert.deepEqual(
      tracker.changes.map(({ label, canRevert }) => ({ label, canRevert })),
      [{ label: "second", canRevert: false }],
    );
    tracker.invalidateCheckpoints();
    for (let i = 0; i < 25; i++) tracker.recordShellRequest(root, "session");
    assert.ok(tracker.hasProtectedRecovery);
    assert.equal(tracker.before(id), "second before");
  } finally {
    tracker.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});
