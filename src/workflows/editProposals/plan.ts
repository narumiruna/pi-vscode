import { checkedHunkIds, computeEditHunks, type EditHunk, selectedReplacement } from "./hunks";

interface Target {
  readonly original: string;
  readonly replacement: string;
  /** Multi-file hunks include the path in their label and the original file index in their ID. */
  readonly path?: string;
}

interface Preview<T> {
  readonly selection: string | undefined;
  readonly edits: readonly { readonly target: T; readonly text: string }[];
}

/** Keep the exact text shown to the user. A partial or failed diff cannot authorize Apply. */
export class EditPlan<T extends Target> {
  private readonly changes: readonly { target: T; hunks: readonly EditHunk[] }[];
  public readonly hunks: readonly { id: string; label: string }[];
  private completed?: Preview<T>;
  private disposed = false;

  public constructor(targets: readonly T[]) {
    this.changes = targets
      .map((target, index) => {
        const { hunks } = computeEditHunks(target.original, target.replacement);
        if (target.path === undefined) {
          if (targets.length !== 1) throw new Error("Multi-file edits require a path for each target.");
          return { target, hunks };
        }
        const labelled = hunks.map((hunk) => ({
          ...hunk,
          id: `${index}:${hunk.id}`,
          label: `${target.path}: ${hunk.label}`,
        }));
        return { target, hunks: labelled };
      })
      .filter(({ hunks }) => hunks.length > 0);
    if (!this.changes.length) throw new Error("Pi proposed no changes.");
    this.hunks = this.changes.flatMap(({ hunks }) => hunks.map(({ id, label }) => ({ id, label })));
  }

  public get targets(): readonly T[] {
    return this.changes.map(({ target }) => target);
  }

  public async preview(
    selected: readonly string[] | undefined,
    show: (target: T, text: string) => Promise<void>,
  ): Promise<void> {
    this.completed = undefined;
    this.assertActive();
    const selection = JSON.stringify(selected);
    const selectedIds = checkedHunkIds(this.hunks, selected ?? this.hunks.map(({ id }) => id));
    if (!selectedIds.size) throw new Error("Invalid hunk selection.");
    const edits = [];
    for (const { target, hunks } of this.changes) {
      const chosen = hunks.filter(({ id }) => selectedIds.has(id)).map(({ id }) => id);
      if (!chosen.length) continue;
      const text = selectedReplacement(target.original, hunks, chosen);
      await show(target, text);
      this.assertActive();
      edits.push({ target, text });
    }
    this.completed = { selection, edits };
  }

  public previewed(selected: readonly string[] | undefined): Preview<T>["edits"] {
    this.assertActive();
    const preview = this.completed;
    if (!preview || preview.selection !== JSON.stringify(selected))
      throw new Error("Preview the current hunk selection before applying.");
    return preview.edits;
  }

  public dispose(): void {
    this.disposed = true;
    this.completed = undefined;
  }

  private assertActive(): void {
    if (this.disposed) throw new Error("Edit proposal expired. Regenerate the edit.");
  }
}
