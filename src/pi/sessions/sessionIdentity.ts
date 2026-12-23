import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";

export class MissingSessionFileError extends Error {
  public readonly code = "ENOENT";

  public constructor(cause: unknown) {
    super("ENOENT: The saved Pi session file is missing.", { cause });
    this.name = "MissingSessionFileError";
  }
}

/** A dangling symlink exists even when its target does not. */
async function isMissing(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
}

/** Pi can defer creation of the entire session directory until the first save. */
export async function canonicalAssignedSessionPath(sessionFile: string): Promise<string> {
  if (!path.isAbsolute(sessionFile) || sessionFile.length > 4_096 || sessionFile.includes("\0"))
    throw new Error("Invalid Pi session path.");
  let ancestor = sessionFile;
  const missing: string[] = [];
  while (await isMissing(ancestor)) {
    const { dir, base } = path.parse(ancestor);
    if (dir === ancestor || base === ".." || base === ".") throw new Error("Invalid Pi session path.");
    missing.unshift(base);
    ancestor = dir;
  }
  const canonical = await realpath(ancestor);
  if (missing.length === 0) return canonical;
  if (!(await lstat(canonical)).isDirectory()) throw new Error("Invalid Pi session directory.");
  return path.join(canonical, ...missing);
}

/** Only controlled recovery may reopen a captured assigned path before its first save. */
export async function assertAssignedSessionWorkspace(sessionFile: string, cwd: string): Promise<void> {
  try {
    await assertSessionWorkspace(sessionFile, cwd);
  } catch (error) {
    if (!error || typeof error !== "object" || !("code" in error) || error.code !== "ENOENT") throw error;
    if (!(await isMissing(sessionFile))) throw error; // An existing header with a missing cwd is not an unsaved session.
    await canonicalAssignedSessionPath(sessionFile);
    await realpath(cwd);
  }
}

/** Read only the bounded JSONL header; never load a full session to identify its workspace. */
export async function assertSessionWorkspace(sessionFile: string, cwd: string): Promise<void> {
  if (!path.isAbsolute(sessionFile) || sessionFile.includes("\0")) throw new Error("Invalid Pi session path.");
  const handle = await open(sessionFile, constants.O_RDONLY | constants.O_NOFOLLOW).catch(async (error) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && (await isMissing(sessionFile)))
      throw new MissingSessionFileError(error);
    throw error;
  });
  try {
    if (!(await handle.stat()).isFile()) throw new Error("Pi session is not a regular file.");
    const bytes = Buffer.alloc(16_384);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const newline = bytes.subarray(0, bytesRead).indexOf(10);
    if (newline < 0) throw new Error("Pi session header is missing or oversized.");
    const header: unknown = JSON.parse(bytes.subarray(0, newline).toString("utf8"));
    if (!header || typeof header !== "object" || (header as Record<string, unknown>).type !== "session")
      throw new Error("Invalid Pi session header.");
    const source = (header as Record<string, unknown>).cwd;
    if (typeof source !== "string" || !path.isAbsolute(source) || (await realpath(source)) !== (await realpath(cwd)))
      throw new Error(
        "Pi session belongs to another working directory. Open that workspace explicitly before resuming.",
      );
  } finally {
    await handle.close();
  }
}
