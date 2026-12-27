import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { type PiSessionSummary, SessionNavigation } from "../pi/sessions";

function entry(id: string, file?: string) {
  return { id, runtime: { currentCwd: __dirname, terminalBlocksStartup: false, currentState: { sessionFile: file } } };
}

type Entry = ReturnType<typeof entry> & { closing?: Promise<void> };

class Navigation extends SessionNavigation<Entry, { uri: string; root: string }> {
  public readonly first = entry("first");
  public selected: Entry = this.first;
  public displayed = this.selected;
  public launcher = undefined;
  public generation = 0;
  public disposed = false;
  public readonly entries = new Map<string, Entry>([[this.first.id, this.first]]);
  public readonly hasWorkspace = () => true;
  public readonly workspace = vi.fn(async () => ({ uri: "original", root: __dirname }));
  public readonly startSelected = vi.fn(async () => {
    this.selected.runtime.currentState.sessionFile = __filename;
  });
  public readonly connect = vi.fn(async (_entry: Entry) => {});
  public readonly focusSidebar = vi.fn(async () => {});
  public readonly revealEditorSession = vi.fn((_file: string) => false);
  public readonly pickSession = vi.fn(async (): Promise<string | undefined> => undefined);
  public readonly pickFile = vi.fn(async (): Promise<string | undefined> => undefined);
  public readonly publishList = vi.fn();
  public readonly openSession = vi.fn(async (summary?: PiSessionSummary) => {
    const destination = entry("new", summary?.path);
    this.entries.set(destination.id, destination);
    return destination;
  });

  public rows() {
    return [...this.entries.values()];
  }

  public display(target: Entry) {
    this.selectedInSidebar();
    this.selected = this.displayed = target;
    this.generation++;
  }

  public addSaved(file: string) {
    this.summaries = [{ key: "saved", path: file, sessionId: "expected-header-id", title: "Saved", updatedAt: 0 }];
  }
}

test("a cold open passes the expected identity, releases navigation before history, and reuses the retained writer", async () => {
  const nav = new Navigation();
  const file = await realpath(__filename);
  nav.addSaved(file);
  let complete!: () => void;
  const pending = new Promise<void>((resolve) => {
    complete = resolve;
  });
  nav.connect.mockReturnValueOnce(pending);
  const opening = nav.select("saved");
  assert.equal(await nav.create(), false);
  await assert.rejects(nav.quickSwitch(), /already pending/);
  await vi.waitFor(() => assert.equal(nav.connect.mock.calls.length, 1));
  const retained = nav.displayed;
  assert.equal(nav.openSession.mock.calls[0]?.[0]?.sessionId, "expected-header-id");
  assert.equal(nav.connect.mock.calls[0]?.[0], retained);
  await nav.select(nav.first.id);
  complete();
  await opening;
  assert.equal(nav.displayed, nav.first);
  await nav.select("saved");
  assert.equal(nav.displayed, retained);
  assert.equal(nav.openSession.mock.calls.length, 1);
  retained.closing = Promise.resolve();
  await assert.rejects(nav.select("saved"), /cleanup is unverified/);
});

test("an editor-owned file reveals the existing writer without selecting or focusing the sidebar", async () => {
  const nav = new Navigation();
  nav.addSaved(__filename);
  nav.revealEditorSession.mockReturnValue(true);
  await nav.select("saved", { revealSidebar: true });
  assert.equal(nav.revealEditorSession.mock.calls[0]?.[0], await realpath(__filename));
  assert.equal(nav.displayed, nav.first);
  assert.equal(nav.focusSidebar.mock.calls.length, 0);
  assert.equal(nav.openSession.mock.calls.length, 0);
});

test("a cold selection borrows history only from a live peer in its own workspace", async () => {
  const nav = new Navigation();
  nav.first.runtime.currentCwd = process.cwd();
  nav.first.runtime.currentState.sessionFile = "another-folder.jsonl";
  const local: Entry = entry("local", __filename);
  const cold = entry("cold");
  nav.entries.set(local.id, local);
  nav.entries.set(cold.id, cold);
  nav.display(cold);
  const scan = vi.spyOn(require("../pi/sessions/sessionHistory"), "listRecentPiSessions").mockResolvedValue([]);
  try {
    await nav.quickSwitch();
    assert.deepEqual(scan.mock.calls, [[__filename, __dirname]]);
    assert.equal(nav.startSelected.mock.calls.length, 0);

    local.closing = Promise.resolve();
    await nav.quickSwitch();
    assert.equal(nav.startSelected.mock.calls.length, 1);
    assert.equal(nav.connect.mock.calls[0]?.[0], cold);
    assert.deepEqual(scan.mock.calls[1], [__filename, __dirname]);
  } finally {
    scan.mockRestore();
  }
});

test("a stale picker cannot activate a choice, and the selected peer supplies a missing history location", async () => {
  const nav = new Navigation();
  const cold = entry("cold");
  nav.entries.set(cold.id, cold);
  nav.display(cold);
  nav.pickSession.mockImplementation(async () => {
    nav.generation++;
    return nav.first.id;
  });
  await nav.quickSwitch();
  assert.equal(nav.startSelected.mock.calls.length, 1);
  assert.equal(nav.connect.mock.calls[0]?.[0], cold);
  assert.equal(nav.displayed, cold);
  assert.equal(nav.focusSidebar.mock.calls.length, 0);
});
