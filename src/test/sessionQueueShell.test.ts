import assert from "node:assert/strict";
import { createSessionQueue, createSessionShell } from "../pi/sessions";

test("a replacement in the microtask after resource validation cannot receive a queued instruction", async () => {
  let generation = 1;
  const unexpected = () => assert.fail("a stale instruction cannot bind or mutate the queue");
  const queue = createSessionQueue({
    state: { busy: true, queueable: true },
    async checkResource() {
      const original = generation;
      queueMicrotask(() => {
        generation++;
      });
      return () => {
        if (generation !== original) throw new Error("replaced before submission");
      };
    },
    bind: unexpected,
    validate: unexpected,
    markSideEffects() {},
    update: unexpected,
    disconnect: unexpected,
    delivered: unexpected,
    warn: unexpected,
  });
  await assert.rejects(queue.queueInstruction("followUp", "queued text", { resource: "file" }), /replaced/);
  assert.equal(generation, 2);
  assert.equal(queue.hasPendingQueueWork, false);
});

test("a rejected instruction disconnects the owner captured at dispatch, never its replacement", async () => {
  const calls: string[] = [];
  const bind = (owner: string) => ({
    async send() {
      calls.push(`send:${owner}`);
      current = bind("replacement");
      throw new Error("acknowledgement lost");
    },
    async clear() {
      return { steering: [], followUp: [] };
    },
    async disconnect() {
      calls.push(`disconnect:${owner}`);
    },
  });
  let current = bind("origin");
  const queue = createSessionQueue({
    state: { busy: true, queueable: true },
    bind: () => current,
    checkResource: async () => () => {},
    validate() {},
    markSideEffects() {},
    update() {},
    disconnect: () => void current.disconnect(),
    delivered: () => assert.fail("no user-message start"),
    warn: () => assert.fail("delivery is unconfirmed"),
  });
  await assert.rejects(queue.queueInstruction("steer", "queued text"), /uncertain/);
  assert.deepEqual(calls, ["send:origin", "disconnect:origin"]);
});

test("Stop during direct-shell policy discovery cancels before submission and leaves the idle process alone", async () => {
  const shell = createSessionShell();
  const calls: string[] = [];
  const unexpected = () => assert.fail("no shell execution, abort or cleanup is permitted before submission");
  const execution = shell.execute(
    {
      sessionId: "origin",
      cwd: process.cwd(),
      workspacePath: process.cwd(),
      idle: true,
      trusted: true,
      running: true,
      binding: "current",
      assertCurrent: async () => {},
      async verifyPolicy() {
        calls.push("discover");
        await shell.stop();
      },
      run: unexpected,
      abort: unexpected,
      disconnect: unexpected,
      quarantine: unexpected,
      warn: unexpected,
      readIdentity: unexpected,
      readHistory: unexpected,
      refresh: unexpected,
      progress: unexpected,
      update() {},
    },
    "printf harmless",
    unexpected,
  );
  await assert.rejects(execution, /stale/);
  assert.deepEqual(calls, ["discover"]);
  assert.equal(shell.isActive, false);
});
