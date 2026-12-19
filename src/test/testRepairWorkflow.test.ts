import assert from "node:assert/strict";
import { EditProposalWorkflow } from "../workflows/editProposals";
import { runTestRepair, type TestRepairOperations, validateTestCommand } from "../workflows/testRepair";

const command = validateTestCommand({ executable: "node", args: ["--test", "one test.js"] });
const cwd = "/selected";
const sourcePath = `${cwd}/file.js`;

function fixture() {
  const notices: string[] = [];
  const store = new EditProposalWorkflow(
    () => {},
    (message) => notices.push(message),
  );
  let version = 1;
  let before = "bad\nsame\nold\n";
  let preview = "";
  let locked = false;
  const counts = { approvals: 0, runs: 0, requests: 0, saves: 0, writes: 0, confirmations: 0 };
  const evidence: string[] = [];
  const reports: string[] = [];
  const actions: Promise<void>[] = [];
  const host: TestRepairOperations = {
    cwd,
    sourcePath,
    assertTarget: async () => {},
    validateWorkspace: async () => {},
    captureSource: async () => ({ version, before }),
    assertCurrent: (expected) => assert.equal(version, expected),
    lineEnding: () => "\n",
    confirmRun: async (approved, directory) => {
      assert.deepEqual(approved, command);
      assert.equal(directory, cwd);
      counts.approvals++;
      return true;
    },
    acquireRun: () => {
      assert.equal(locked, false);
      locked = true;
      return () => {
        locked = false;
      };
    },
    run: async (approved, options) => {
      assert.equal(locked, true);
      assert.deepEqual(approved, command);
      assert.deepEqual(options, { cwd, timeoutMs: 60_000, maxBytes: 256 * 1024 });
      counts.runs++;
      return {
        exitCode: 1,
        status: "exited",
        stdout: Buffer.from(`failure ${counts.runs}`),
        stderr: Buffer.from(" token=supersecretvalue"),
        cleanup: "done",
      };
    },
    inspect: async (_, text) => {
      reports.push(text);
    },
    inspectForTransmission: async (text, limit) => {
      assert.equal(limit, 400_000);
      evidence.push(text);
      return "inspected and redacted";
    },
    promptReadOnly: async ({ validate, context }) => {
      validate();
      assert.equal(context.content, "inspected and redacted");
      counts.requests++;
      return `<<<PI_VSCODE_REPLACEMENT_START>>>\nfix ${counts.requests}\nsame\nnew\n\n<<<PI_VSCODE_REPLACEMENT_END>>>`;
    },
    addEditProposal(input) {
      const id = store.add(input);
      actions.push(
        (async () => {
          try {
            // Exercise the conversation's real hunk selection and proposal lifecycle.
            store.select(id, [store.hunkChoices(id)[0].id]);
            await store.handleLockedAction(id, "preview", cwd);
            if (store.states.find((state) => state.id === id)?.status === "previewed")
              await store.handleLockedAction(id, "apply", cwd);
          } finally {
            if (store.states.find((state) => state.id === id)?.status === "failed") store.clear();
          }
        })(),
      );
    },
    preview: async (text) => {
      preview = text;
    },
    releasePreview: () => {
      preview = "";
    },
    confirmSaveAndRerun: async () => {
      counts.confirmations++;
      return true;
    },
    apply: async (length, text) => {
      assert.equal(length, before.length);
      assert.equal(text, preview);
      assert.equal(text, `fix ${counts.requests}\nsame\nold\n`);
      counts.writes++;
      version++;
      before = text;
      return true;
    },
    save: async () => {
      counts.saves++;
      return true;
    },
  };
  const run = async () => {
    try {
      await runTestRepair(command, host);
    } finally {
      await Promise.all(actions);
      assert.equal(locked, false);
    }
  };
  return { run, host, counts, store, notices, evidence, reports };
}

test("two approved repairs rerun only the original command, using fresh evidence and the selected preview", async () => {
  const { run, counts, evidence, reports, store } = fixture();
  await run();
  assert.deepEqual(counts, { approvals: 3, runs: 3, requests: 2, saves: 2, writes: 2, confirmations: 2 });
  assert.deepEqual(
    store.states.map((state) => state.status),
    ["applied", "applied"],
  );
  assert.equal(evidence.length, 2);
  for (const [index, text] of evidence.entries()) {
    const snapshot = JSON.parse(text);
    assert.deepEqual(snapshot.command, command);
    assert.equal(snapshot.repository, cwd);
    assert.equal(snapshot.source.path, sourcePath);
    assert.equal(snapshot.source.text, index ? "fix 1\nsame\nold\n" : "bad\nsame\nold\n");
    assert.equal(snapshot.attemptsRemaining, 2 - index);
    assert.equal(snapshot.output, `failure ${index + 1} token=[REDACTED]`);
  }
  assert.match(reports[1], /Two repair attempts exhausted/);
});

test.each(["refusal", "retarget", "dispose", "changed source"])(
  "no write or rerun after %s at approval",
  async (reason) => {
    const { run, host, counts, store, notices } = fixture();
    host.readLog = async () => "user supplied";
    host.confirmSaveAndRerun = async () => {
      if (reason === "retarget")
        host.validateWorkspace = async () => {
          throw new Error("Workspace changed");
        };
      if (reason === "dispose") store.clear();
      if (reason === "changed source")
        host.assertCurrent = () => {
          throw new Error("Source changed");
        };
      return reason !== "refusal";
    };
    await run();
    assert.equal(counts.requests, 1);
    assert.equal(counts.runs + counts.saves + counts.writes, 0);
    assert.match(notices.join(" "), /cancelled|changed|expired/);
  },
);

test("failed save keeps the approved edit but cannot authorize another command", async () => {
  const { run, host, counts } = fixture();
  host.save = async () => false;
  await assert.rejects(run(), /could not be saved/);
  assert.equal(counts.writes, 1);
  assert.equal(counts.runs, 1);
  assert.equal(counts.approvals, 1);
});

test("a supplied log is not observed evidence; declining the rerun does not start a command", async () => {
  const { run, host, counts, evidence } = fixture();
  host.readLog = async () => "manually supplied";
  host.confirmRun = async () => false;
  await run();
  assert.equal(JSON.parse(evidence[0]).status, "supplied-log");
  assert.equal(counts.saves, 1);
  assert.equal(counts.requests, 1);
  assert.equal(counts.runs, 0);
});

test.each(["cancelled", "timeout", "output-limit"] as const)("%s rerun blocks the second proposal", async (status) => {
  const { run, host, counts, reports } = fixture();
  host.readLog = async () => "manually supplied";
  const observed = host.run;
  host.run = async (...args) => ({ ...(await observed(...args)), status });
  await run();
  assert.equal(counts.requests, 1);
  assert.equal(counts.runs, 1);
  assert.equal(counts.writes, 1);
  assert.ok(reports[0].includes(status));
});

test("failed preview and declined transmission cannot authorize edits", async () => {
  const { run, host, counts, notices } = fixture();
  host.preview = async () => {
    throw new Error("Failed diff");
  };
  await run();
  assert.match(notices[0], /Failed diff/);
  host.inspectForTransmission = async () => undefined;
  await run();
  assert.equal(counts.requests, 1);
  assert.equal(counts.confirmations + counts.writes + counts.saves, 0);
});
