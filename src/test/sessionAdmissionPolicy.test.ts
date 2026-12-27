import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { InteractiveSessionSlots, SessionAdmission, verifySessionWorkspace } from "../pi/sessions";

test("a launcher holds no slot until admission and rolls back stale or failed safety activation", async () => {
  const slots = new InteractiveSessionSlots();
  const launcher = new SessionAdmission();
  let generation = 1;
  const activate = vi.fn();
  const options = { generation: () => generation, activate };
  assert.equal(slots.count, 0);
  const pending = launcher.admit(slots, async () => "workspace", options);
  assert.equal(slots.count, 1);
  generation++;
  await assert.rejects(pending, /selection changed/);
  assert.equal(await launcher.admit(slots, async () => undefined, options), undefined);
  assert.equal(activate.mock.calls.length, 0);
  activate.mockImplementationOnce(() => {
    throw new Error("safety failed");
  });
  await assert.rejects(
    launcher.admit(slots, async () => "workspace", options),
    /safety failed/,
  );
  assert.equal(slots.count, 0);
  await launcher.admit(slots, async () => "workspace", options);
  assert.equal(slots.count, 1);
  assert.equal(launcher.admitted, true);
});

test("closing rechecks recovery ownership after confirmation and never prompts for Primary", async () => {
  const admission = new SessionAdmission();
  let protectedRecovery = false;
  const confirm = vi.fn(async () => {
    protectedRecovery = true;
    return true;
  });
  const stop = vi.fn(async () => {});
  const close = () =>
    admission.requestClose({
      isCurrent: () => true,
      hasRecovery: () => protectedRecovery,
      confirm,
      stop,
    });
  await close();
  assert.equal(confirm.mock.calls.length, 0);
  await admission.admit(new InteractiveSessionSlots(), async () => "workspace");
  await assert.rejects(close(), /failed-restore/);
  await assert.rejects(close(), /failed-restore/);
  assert.equal(confirm.mock.calls.length, 1);
  assert.equal(stop.mock.calls.length, 0);
});

test.each(["verified", "late-warning", "rejection"])("slot ownership through %s shutdown", async (result) => {
  const slots = new InteractiveSessionSlots();
  const admission = new SessionAdmission();
  await admission.admit(slots, async () => "workspace");
  for (let i = 1; i < slots.capacity; i++) slots.acquire();
  const shutdown = vi.fn(async () => {
    await Promise.resolve();
    if (result === "late-warning") admission.observe({ type: "runtime_warning", warningCode: "cleanup-unverified" });
    if (result === "rejection") throw new Error("unverified");
  });
  const cleanup = { shutdown, dispose: vi.fn(), forget: vi.fn(), warn: vi.fn() };
  const closing = admission.close(cleanup);
  assert.equal(admission.close(cleanup), closing);
  assert.throws(() => slots.acquire(), /session slot/);
  assert.equal(cleanup.dispose.mock.calls.length, 0);
  await closing;
  assert.equal(shutdown.mock.calls.length, 1);
  assert.equal(cleanup.dispose.mock.calls.length, 1);
  const verified = result === "verified";
  assert.equal(slots.count, verified ? slots.capacity - 1 : slots.capacity);
  assert.equal(cleanup.forget.mock.calls.length, verified ? 1 : 0);
  assert.equal(cleanup.warn.mock.calls.length, verified ? 0 : 1);
  assert.equal(admission.cleanupUnverified, !verified);
});

test("canonical admission rejects a changed root and rechecks the opened binding after filesystem reads", async () => {
  const root = await realpath(__dirname);
  const assertBinding = vi.fn();
  assert.equal(await verifySessionWorkspace(__dirname, root, assertBinding), root);
  assert.equal(assertBinding.mock.calls.length, 2);
  await assert.rejects(verifySessionWorkspace(__dirname, root, assertBinding, path.dirname(root)), /workspace changed/);
  await assert.rejects(verifySessionWorkspace(__dirname, path.dirname(root), assertBinding), /workspace changed/);
});
