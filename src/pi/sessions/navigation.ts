import { randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import { listRecentPiSessions, type PiSessionSummary } from "./sessionHistory";

interface Destination {
  readonly id: string;
  readonly closing?: Promise<void>;
  readonly runtime: {
    readonly currentCwd: string;
    readonly terminalBlocksStartup: boolean;
    readonly currentState: { readonly sessionFile?: string };
  };
}

interface Workspace {
  readonly root: string;
  readonly uri: { toString(): string };
}

/** Navigation consults the existing entries. It never owns another writer or changes the origin of active work. */
export abstract class SessionNavigation<Entry extends Destination, Binding extends Workspace> {
  protected abstract readonly entries: ReadonlyMap<string, Entry>;
  protected abstract readonly selected: Entry;
  protected abstract readonly displayed: Entry;
  protected abstract readonly launcher: Entry | undefined;
  protected abstract readonly generation: number;
  protected abstract readonly disposed: boolean;
  protected abstract hasWorkspace(entry: Entry): boolean;
  protected abstract workspace(entry?: Entry): Promise<Binding>;
  protected abstract startSelected(workspace: Binding): Promise<void>;
  protected abstract openSession(summary?: PiSessionSummary): Promise<Entry>;
  protected abstract connect(entry: Entry): Promise<void>;
  protected abstract display(entry: Entry): void;
  protected abstract revealEditorSession(file: string): boolean;
  protected abstract focusSidebar(): PromiseLike<unknown>;
  protected abstract pickSession(): Promise<string | undefined>;
  protected abstract pickFile(): Promise<string | undefined>;
  protected abstract rows(): readonly { readonly id: string }[];
  protected abstract publishList(): void;

  private savedIndex?: { cwd: string; summaries: PiSessionSummary[] };
  private refreshSequence = 0;
  private lastLocation?: { file: string; cwd: string };
  private navigating = false;
  private picking = false;
  private cycle: readonly string[] = [];
  private editorCycleId: string | undefined;

  // Selection can change before discovery finishes, or without starting a new scan.
  protected get summaries(): PiSessionSummary[] {
    const index = this.savedIndex;
    return index && index.cwd === this.selected.runtime.currentCwd ? index.summaries : [];
  }

  protected set summaries(summaries: PiSessionSummary[]) {
    this.savedIndex = { cwd: this.selected.runtime.currentCwd, summaries };
  }

  protected selectedInSidebar(): void {
    this.editorCycleId = undefined;
  }

  private beginNavigation(): boolean {
    if (this.picking) throw new Error("A session picker is already open.");
    if (this.navigating) return false;
    this.navigating = true;
    return true;
  }

  public async create(): Promise<boolean> {
    if (!this.beginNavigation()) return false;
    try {
      const entry = await this.openSession();
      this.cycle = [];
      this.display(entry);
      return true;
    } finally {
      this.navigating = false;
    }
  }

  private ownerOf(file: string): Entry | undefined {
    return [...this.entries.values()].find((entry) => entry.runtime.currentState.sessionFile === file);
  }

  public async select(id: string, options?: { readonly revealSidebar: boolean }): Promise<boolean> {
    if (!this.beginNavigation()) return false;
    let connect: Entry | undefined;
    try {
      let entry = this.entries.get(id);
      // A retained conversation can be selected even if the outgoing folder was removed.
      const live = entry && entry !== this.launcher;
      await this.workspace(live && !this.hasWorkspace(this.selected) ? entry : this.selected);
      if (!entry || entry === this.launcher) {
        const summary = this.summaries.find((item) => item.key === id);
        if (!summary) throw new Error("The saved session is no longer in this index. Refresh Sessions.");
        const file = await realpath(summary.path);
        entry = this.ownerOf(file);
        if (!entry) {
          if (this.revealEditorSession(file)) {
            this.editorCycleId = summary.key;
            return true;
          }
          entry = connect = await this.openSession(summary);
          // Loading changes this conversation's ID, not its position in the cycle.
          const retainedId = entry.id;
          this.cycle = this.cycle.map((member) => (member === summary.key ? retainedId : member));
        }
      }
      if (entry.closing) throw new Error("This session is closing or its cleanup is unverified.");
      if (entry !== this.displayed || entry.id !== id) this.display(entry);
      else this.selectedInSidebar();
    } finally {
      this.navigating = false;
    }
    // A cold history load belongs to its destination and must not block another selection.
    await Promise.all([
      connect ? this.connect(connect) : undefined,
      options?.revealSidebar ? this.focusSidebar() : undefined,
    ]);
    return true;
  }

  private get historyOwner(): Entry {
    const { runtime } = this.selected;
    if (runtime.currentState.sessionFile) return this.selected;
    const cwd = runtime.currentCwd;
    for (const entry of this.entries.values()) {
      if (!entry.closing && entry.runtime.currentState.sessionFile && entry.runtime.currentCwd === cwd) return entry;
    }
    return this.selected;
  }

  private async prepareNativeNavigation(): Promise<void> {
    if (!this.hasWorkspace(this.selected)) {
      const peer = [...this.entries.values()].find(
        (entry) => !entry.closing && entry !== this.launcher && this.hasWorkspace(entry),
      );
      // Validate an open folder for live navigation only. Do not discover history or start the old selection.
      await this.workspace(peer);
      this.summaries = [];
      return;
    }
    const workspace = await this.workspace();
    if (!this.historyOwner.runtime.currentState.sessionFile) {
      // A retained terminal blocks writer startup, not navigation between live conversations.
      if (this.selected === this.launcher || this.selected.runtime.terminalBlocksStartup) {
        await this.refresh();
        return;
      }
      const owner = this.selected;
      await this.startSelected(workspace);
      await this.connect(owner);
    }
    if (!this.historyOwner.runtime.currentState.sessionFile)
      throw new Error("Pi has no current session location. Reconnect before switching sessions.");
    const current = await this.workspace();
    if (current.uri.toString() !== workspace.uri.toString() || current.root !== workspace.root)
      throw new Error("Pi workspace changed.");
    await this.refresh();
  }

  private async pick(kind: "recent" | "file"): Promise<boolean> {
    if (this.picking || this.navigating) throw new Error("A session navigation action is already pending.");
    this.picking = true;
    let destination: string | undefined;
    try {
      if (kind === "recent") await this.prepareNativeNavigation();
      else await this.workspace();
      const generation = this.generation;
      destination = await (kind === "recent" ? this.pickSession() : this.pickFile());
      if (!destination || this.disposed || generation !== this.generation) return false;
    } finally {
      this.picking = false;
    }
    if (kind === "recent") return this.select(destination, { revealSidebar: true });
    return this.resumeFile(destination);
  }

  public async quickSwitch(): Promise<void> {
    await this.pick("recent");
  }

  public resume(): Promise<boolean> {
    return this.pick("file");
  }

  public async cycleSession(direction: -1 | 1): Promise<void> {
    if (this.picking || this.navigating) throw new Error("A session navigation action is already pending.");
    await this.prepareNativeNavigation();
    const rows = this.rows();
    const members = new Set(rows.map((row) => row.id));
    if (!this.cycle.length || this.cycle.length !== members.size || this.cycle.some((id) => !members.has(id)))
      this.cycle = rows.map((row) => row.id);
    if (!this.cycle.length) return;
    if (this.editorCycleId && !members.has(this.editorCycleId)) this.editorCycleId = undefined;
    const index = this.cycle.indexOf(this.editorCycleId ?? this.selected.id);
    const next =
      index < 0
        ? direction > 0
          ? 0
          : this.cycle.length - 1
        : (index + direction + this.cycle.length) % this.cycle.length;
    const id = this.cycle[next];
    if (id) await this.select(id, { revealSidebar: true });
  }

  private async resumeFile(selected: string): Promise<boolean> {
    const file = await realpath(selected);
    const owned = this.ownerOf(file);
    if (owned) return this.select(owned.id);
    // Initial-session startup still verifies the canonical header and workspace before spawning.
    const summary = {
      key: randomBytes(12).toString("hex"),
      path: file,
      sessionId: "",
      title: "Resumed session",
      updatedAt: 0,
    };
    this.summaries = [...this.summaries.slice(0, 99), summary];
    return this.select(summary.key);
  }

  public async refresh(): Promise<void> {
    if (this.disposed) return;
    const sequence = ++this.refreshSequence;
    if (!this.hasWorkspace(this.selected)) {
      this.summaries = [];
      this.publishList();
      return;
    }
    const owner = this.historyOwner;
    const cwd = owner.runtime.currentCwd;
    const assigned = owner.runtime.currentState.sessionFile;
    if (assigned) this.lastLocation = { file: assigned, cwd };
    const file = assigned ?? (this.lastLocation?.cwd === cwd ? this.lastLocation.file : undefined);
    if (file) {
      const summaries = await listRecentPiSessions(file, cwd);
      if (
        summaries &&
        !this.disposed &&
        sequence === this.refreshSequence &&
        this.hasWorkspace(this.selected) &&
        owner === this.historyOwner &&
        cwd === owner.runtime.currentCwd &&
        assigned === owner.runtime.currentState.sessionFile
      )
        this.summaries = summaries;
    }
    this.publishList();
  }
}
