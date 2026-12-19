import assert from "node:assert/strict";
import type { TextDocument } from "vscode";
import { type EditProposalInput, EditProposalWorkflow } from "../workflows/editProposals";
import { hasOperation } from "../workspace/operations";
import { installVscodeMock, MockUri } from "./vscodeMock";

const vscode = installVscodeMock();
vscode.WorkspaceEdit = class {
  replace() {}
};
const { addDocumentEditProposal, EditPreviewProvider } =
  require("../vscode/commands/editProposalController") as typeof import("../vscode/commands/editProposalController");

afterAll(() => vscode.restore());

function fixture() {
  const previews = new EditPreviewProvider();
  const diff = vi.fn(async () => {});
  const apply = vi.fn(async () => true);
  const validate = vi.fn(async () => {});
  vscode.commands.executeCommand = diff;
  vscode.workspace.applyEdit = apply;
  const document = {
    uri: MockUri.file("/workspace/edit.ts"),
    version: 1,
    eol: vscode.EndOfLine.LF,
    getText: () => "a\nb\nc\n",
    offsetAt: ({ line }: { line: number }) => line * 2,
  } as unknown as TextDocument;
  const notices: string[] = [];
  const store = new EditProposalWorkflow(
    () => {},
    (message) => notices.push(message),
  );
  let callbacks: EditProposalInput | undefined;
  const id = addDocumentEditProposal(
    previews,
    {
      addEditProposal: (input) => {
        callbacks = input;
        return store.add(input);
      },
    },
    { document, version: 1, range: new vscode.Range(0, 0, 3, 0) },
    "A\nb\nC\n",
    "Edit",
    validate,
  );
  assert(callbacks);
  return { previews, diff, apply, validate, store, notices, id, callbacks };
}

test.each(["preview", "apply"] as const)(
  "clearing a proposal while %s validates cancels the pending host action",
  async (action) => {
    const { previews, diff, apply, validate, store, notices, id } = fixture();
    const root = process.cwd();
    try {
      if (action === "apply") await store.handleLockedAction(id, "preview", root);
      diff.mockClear();
      let resume!: () => void;
      validate.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resume = resolve;
          }),
      );
      const pending = store.handleLockedAction(id, action, root);
      assert(hasOperation(root));
      store.clear();
      resume();
      await pending;
      assert.equal(hasOperation(root), false);
      assert.equal(diff.mock.calls.length, 0, "a cleared proposal must not open a diff");
      assert.equal(apply.mock.calls.length, 0, "a cleared proposal must not write to the editor");
      assert.deepEqual(notices, ["Edit proposal expired. Regenerate the edit."]);
      assert.deepEqual(store.states, []);
    } finally {
      store.clear();
      previews.dispose();
    }
  },
);

test("a rejected native diff cannot authorize the proposed replacement", async () => {
  const { previews, diff, apply, store, callbacks } = fixture();
  try {
    diff.mockRejectedValueOnce(new Error("Diff failed"));
    await assert.rejects(callbacks.onPreview(["h0"]), /Diff failed/);
    await assert.rejects(callbacks.onApply(["h0"]), /Preview/);
    assert.equal(apply.mock.calls.length, 0);
  } finally {
    store.clear();
    previews.dispose();
  }
});
