import assert from "node:assert/strict";
import { ConversationRequestLifecycle, ConversationSideEffectTracker, executeSessionRequest } from "../pi/sessions";

function fixture() {
  const lifecycle = new ConversationRequestLifecycle();
  const controller = new AbortController();
  const events: string[] = [];
  const record = (name: string) => {
    events.push(name);
  };
  const owner = { session: "a", generation: 1 };
  const current = { ...owner };
  const operations: Parameters<typeof executeSessionRequest>[0] = {
    lifecycle,
    signal: controller.signal,
    isCurrent: () => owner.session === current.session && owner.generation === current.generation,
    checks: { validate: () => record("validate"), preflight: async () => record("preflight") },
    prepare: async () => record("capture"),
    commit: () => record("commit"),
    submit: async (prepare, accepted) => {
      const commit = await prepare();
      commit();
      record("write");
      accepted?.();
      return "answer";
    },
    accepted: () => record("accepted"),
    settled: () => record("settled"),
    finishCheckpoint: async (status) => record(status),
    refreshHistory: async () => record("refresh"),
    onResponse: record,
    failed: record,
  };
  return { operations, events, lifecycle, controller, current };
}

test("the origin accepts input after dispatch and publishes only after settlement and history refresh", async () => {
  const { operations, events, lifecycle } = fixture();
  assert.equal(await executeSessionRequest(operations), "answer");
  assert.deepEqual(events, [
    "validate",
    "preflight",
    "capture",
    "validate",
    "commit",
    "write",
    "accepted",
    "settled",
    "completed",
    "refresh",
    "answer",
  ]);
  assert.equal(lifecycle.canRetry, false);
});

test.each(["client", "session", "stop"])("%s during capture cannot dispatch or accept input", async (change) => {
  const { operations, events, current, lifecycle, controller } = fixture();
  await assert.rejects(
    executeSessionRequest({
      ...operations,
      prepare: async () => {
        if (change === "client") current.generation++;
        if (change === "session") current.session = "b";
        if (change === "stop") {
          lifecycle.cancel();
          controller.abort();
        }
      },
    }),
    /cancelled|changed/,
  );
  assert.deepEqual(events, ["validate", "preflight", change === "stop" ? "cancelled" : "completed", "dispatch"]);
});

test("history failure after settlement never authorizes replay or late response publication", async () => {
  const { operations, events, lifecycle } = fixture();
  await assert.rejects(
    executeSessionRequest({
      ...operations,
      refreshHistory: async () => {
        throw Error("offline");
      },
    }),
    /offline/,
  );
  assert.equal(lifecycle.canRetry, false);
  assert.equal(events.at(-1), "history");
  assert(!events.includes("answer"));
});

test("a tool event prevents retry even if transport settlement fails", async () => {
  const { operations, events, lifecycle } = fixture();
  await assert.rejects(
    executeSessionRequest({
      ...operations,
      submit: async () => {
        new ConversationSideEffectTracker(lifecycle).record(undefined, "write");
        throw Error("exit");
      },
    }),
    /exit/,
  );
  assert.deepEqual(events, ["completed", "side-effects"]);
  assert.equal(lifecycle.canRetry, false);
});
