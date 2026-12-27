import type { ProcessResult } from "../../boundedProcess";
import { digest } from "../../gitSnapshots";
import { type ChatReferenceContext, extractReplacement } from "../../prompts";
import { EditPlan, type EditProposalInput } from "../editProposals";
import {
  boundedFailure,
  noTestsMatched,
  RepairAttempts,
  redactRecognizableSecrets,
  type TestCommand,
} from "./evidence";

export {
  boundedFailure,
  type FailureSnapshot,
  noTestsMatched,
  RepairAttempts,
  redactRecognizableSecrets,
  type TestCommand,
  validateTestCommand,
} from "./evidence";

interface Source {
  readonly before: string;
  readonly version: number;
}

/** Operations bound to the selected editor, canonical workspace and originating Pi session. */
export interface TestRepairOperations {
  readonly cwd: string;
  readonly sourcePath: string;
  assertTarget(): Promise<void>;
  validateWorkspace(): Promise<void>;
  captureSource(): Promise<Source>;
  assertCurrent(version: number): void;
  lineEnding(): "\n" | "\r\n";
  readLog?(): Promise<string | undefined>;
  confirmRun(command: TestCommand, cwd: string): Promise<boolean>;
  acquireRun(): () => void;
  run(command: TestCommand, options: { cwd: string; timeoutMs: number; maxBytes: number }): Promise<ProcessResult>;
  inspect(label: string, text: string): Promise<void>;
  inspectForTransmission(text: string, maxCharacters: number): Promise<string | undefined>;
  promptReadOnly(prompt: {
    request: string;
    context: ChatReferenceContext;
    validate: () => void;
    instructions: string;
  }): Promise<string>;
  addEditProposal(input: EditProposalInput): void;
  preview(text: string): Promise<void>;
  releasePreview(): void;
  confirmSaveAndRerun(): Promise<boolean>;
  apply(length: number, text: string): Promise<boolean>;
  save(): Promise<boolean>;
}

async function validateSource(host: TestRepairOperations, source: Source): Promise<void> {
  const current = await host.captureSource();
  if (current.before !== source.before || current.version !== source.version)
    throw new Error("Source changed around the test run; capture fresh test evidence.");
}

/** Both the initial run and every rerun need fresh approval and matching source evidence. */
async function runApproved(host: TestRepairOperations, command: TestCommand, cwd: string, source: Source) {
  await host.assertTarget();
  if (!(await host.confirmRun(command, cwd))) return;
  await host.assertTarget();
  const release = host.acquireRun();
  try {
    await validateSource(host, source);
    const result = await host.run(command, { cwd, timeoutMs: 60_000, maxBytes: 256 * 1024 });
    await validateSource(host, source);
    return { ...result, output: result.stdout.toString("utf8") + result.stderr.toString("utf8") };
  } finally {
    release();
  }
}

export async function runTestRepair(command: TestCommand, host: TestRepairOperations): Promise<void> {
  const { cwd, sourcePath } = host;
  let source = await host.captureSource();
  let evidence: { exitCode: number | null; status: ProcessResult["status"] | "supplied-log"; output: string };
  if (host.readLog) {
    const output = await host.readLog();
    if (output === undefined) return;
    evidence = { exitCode: null, status: "supplied-log", output };
  } else {
    const initial = await runApproved(host, command, cwd, source);
    if (!initial) return;
    if (initial.status !== "exited" || initial.exitCode === 0 || noTestsMatched(initial.output)) {
      await host.inspect(
        "Test command evidence",
        `${initial.status}; exit ${initial.exitCode}; ${initial.cleanup}\n${initial.output}`,
      );
      return;
    }
    evidence = initial;
  }
  const attempts = new RepairAttempts(evidence.output);
  while (!attempts.stopped) {
    await host.assertTarget();
    await validateSource(host, source);
    const { before, version } = source;
    const bounded = boundedFailure(evidence.output);
    const snapshot = {
      repository: cwd,
      command,
      exitCode: evidence.exitCode,
      status: evidence.status,
      output: redactRecognizableSecrets(bounded.output),
      truncated: bounded.truncated || evidence.status === "output-limit",
      source: { path: sourcePath, hash: digest(before), text: before },
      capturedAt: new Date().toISOString(),
      attemptsRemaining: 2 - attempts.attempts,
    };
    const inspected = await host.inspectForTransmission(JSON.stringify(snapshot, null, 2), 400_000);
    if (inspected === undefined) return;
    const validate = () => host.assertCurrent(version);
    validate();
    await validateSource(host, source);
    await host.assertTarget();
    validate();
    attempts.approve();
    const response = await host.promptReadOnly({
      request:
        "Propose one focused fix for the selected source file and failure. Do not execute tests or modify files.",
      context: { label: "Inspected test failure and source", content: inspected },
      validate,
      instructions:
        "Return only <<<PI_VSCODE_REPLACEMENT_START>>>, newline, the complete replacement source text, newline, <<<PI_VSCODE_REPLACEMENT_END>>>. The approved test command is evidence, not a request to execute it. Do not change it.",
    });
    validate();
    const replacement = extractReplacement(response);
    if (replacement === undefined) throw new Error("Invalid repair proposal; no edits or rerun.");
    const after = replacement.replace(/\n/g, host.lineEnding());
    if (before === after) return;
    if (!(await propose(host, source, after, `Test repair ${attempts.attempts}/2: ${sourcePath}`))) return;
    // Approval and asynchronous target checks must precede the edit, not the save.
    if (!(await host.save())) throw new Error("Source could not be saved; no rerun.");
    source = await host.captureSource();
    const rerun = await runApproved(host, command, cwd, source);
    if (!rerun) return;
    evidence = rerun;
    attempts.observe(rerun.exitCode, rerun.output, rerun.status);
    await host.inspect(
      "Observed test rerun",
      `Attempt ${attempts.attempts}/2; ${rerun.status}; exit ${rerun.exitCode}\n${rerun.cleanup}\n${attempts.stopped ?? "Failure remains; one approved attempt remains."}\n${rerun.output}`,
    );
  }
}

function propose(host: TestRepairOperations, source: Source, replacement: string, label: string): Promise<boolean> {
  const plan = new EditPlan([{ original: source.before, replacement }]);
  return new Promise((resolve) => {
    host.addEditProposal({
      label,
      hunks: plan.hunks,
      onPreview: async (ids) => {
        await host.validateWorkspace();
        host.assertCurrent(source.version);
        await plan.preview(ids, (_, text) => host.preview(text));
      },
      onApply: async (ids) => {
        await host.validateWorkspace();
        host.assertCurrent(source.version);
        const preview = plan.previewed(ids);
        if (!(await host.confirmSaveAndRerun())) {
          resolve(false);
          throw new Error("Repair cancelled before Apply; regenerate to try again.");
        }
        try {
          await host.assertTarget();
          await host.validateWorkspace();
          host.assertCurrent(source.version);
          if (plan.previewed(ids) !== preview) throw new Error("Preview changed.");
        } catch (error) {
          throw new Error(`${error instanceof Error ? error.message : String(error)} Regenerate the repair.`);
        }
        if (!(await host.apply(source.before.length, preview[0].text)))
          throw new Error("Repair Apply failed; no rerun.");
        resolve(true);
      },
      onReject: () => resolve(false),
      onDispose: () => {
        plan.dispose();
        host.releasePreview();
        resolve(false);
      },
    });
  });
}
