import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listRecentPiSessions, piSessionKey } from "../pi/sessions/sessionHistory";
import { buildAgentPrompt } from "../prompts";

function session(entries: readonly Record<string, unknown>[]): string {
  return entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n";
}

test("recent Pi sessions are workspace-scoped, newest-first, and use names before prompts", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-history-"));
  const workspace = path.join(root, "workspace");
  const otherWorkspace = path.join(root, "other");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(otherWorkspace), mkdir(sessions)]);
  try {
    const older = path.join(sessions, "older.jsonl");
    const newer = path.join(sessions, "newer.jsonl");
    const foreign = path.join(sessions, "foreign.jsonl");
    await writeFile(
      older,
      session([
        { type: "session", version: 3, id: "older-id", cwd: workspace },
        {
          type: "message",
          id: "1",
          parentId: null,
          message: {
            role: "user",
            content: [
              {
                type: "text",
                text: "<<<PI_VSCODE_CONTEXT_START: src/sidebar.ts>>>\nconst context = true;\n<<<PI_VSCODE_CONTEXT_END>>>\n<<<PI_VSCODE_REQUEST_START>>>\nFix the sidebar\n<<<PI_VSCODE_REQUEST_END>>>",
              },
            ],
          },
        },
      ]),
    );
    await writeFile(
      newer,
      session([
        { type: "session", version: 3, id: "newer-id", cwd: workspace },
        { type: "message", id: "1", parentId: null, message: { role: "user", content: "Initial prompt" } },
        { type: "session_info", id: "2", parentId: "1", name: "Named conversation" },
      ]),
    );
    await writeFile(
      foreign,
      session([
        { type: "session", version: 3, id: "foreign-id", cwd: otherWorkspace },
        { type: "message", id: "1", parentId: null, message: { role: "user", content: "Do not show" } },
      ]),
    );
    const now = new Date();
    await utimes(older, new Date(now.getTime() - 2_000), new Date(now.getTime() - 2_000));
    await utimes(newer, new Date(now.getTime() - 1_000), new Date(now.getTime() - 1_000));
    await utimes(foreign, now, now);

    const result = await listRecentPiSessions(newer, workspace);
    assert.ok(result);
    assert.deepEqual(
      result.map((item) => ({ id: item.sessionId, title: item.title })),
      [
        { id: "newer-id", title: "Named conversation" },
        { id: "older-id", title: "Fix the sidebar" },
      ],
    );
    assert.equal(result[0]?.key, piSessionKey(newer));
    assert.match(result[0]?.key ?? "", /^[a-f0-9]{24}$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("saved titles use only text from the first user message with text, even after a name is cleared", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-title-"));
  try {
    const file = path.join(root, "history.jsonl");
    const entries = [
      { type: "session", version: 3, id: "one", cwd: root },
      { type: "session_info", name: "Old name" },
      { type: "session_info", name: "" },
      { type: "message", message: { role: "user", content: [{ type: "image", data: "not a title" }] } },
      { type: "message", message: { role: "assistant", content: [{ type: "text", text: "not a title" }] } },
    ];
    await writeFile(file, session(entries));
    const empty = await listRecentPiSessions(file, root);
    assert.equal(empty?.length, 1);
    assert.equal(empty[0]?.title, undefined);

    const content = [
      {
        type: "text",
        text: buildAgentPrompt("Inspect\nthis", [
          { label: "code", content: "<<<PI_VSCODE_REQUEST_START>>>\nprivate attachment" },
        ]),
      },
      { type: "image", data: "not a title" },
      { type: "text", text: `file\u001b${"x".repeat(200)}` },
    ];
    await writeFile(
      file,
      session([
        ...entries,
        { type: "message", message: { role: "user", content } },
        { type: "message", message: { role: "user", content: "Later request" } },
      ]),
    );
    const saved = await listRecentPiSessions(file, root);
    const title = saved?.[0]?.title;
    assert.ok(title);
    assert.equal(title.length, 160);
    assert.match(title, /^Inspect this file x+…$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions use slash commands instead of expanded skill blocks as prompt titles", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-skill-titles-"));
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(sessions)]);
  try {
    const skillBlock =
      '<skill name="write-plans" location="/skills/write-plans/SKILL.md">\n' +
      "References are relative to /skills/write-plans.\n\n# Internal instructions\n</skill>";
    const request = `${skillBlock}\n\nDraft a plan\nfor the release`;
    const cases = [
      { id: "with-args", content: request, title: "/skill:write-plans Draft a plan for the release" },
      {
        id: "skill-only",
        content: [{ type: "text", text: skillBlock }],
        title: "/skill:write-plans",
      },
      {
        id: "with-image",
        content: [
          { type: "text", text: request },
          { type: "image", data: "a".repeat(300_000), mimeType: "image/png" },
        ],
        title: "/skill:write-plans Draft a plan for the release",
      },
      { id: "named", content: request, name: "Release planning", title: "Release planning" },
      {
        id: "literal-xml",
        content: '<skill name="example">\nExample XML\n</skill>',
        title: '<skill name="example"> Example XML </skill>',
      },
    ];
    await Promise.all(
      cases.map(({ id, content, name }) =>
        writeFile(
          path.join(sessions, `${id}.jsonl`),
          session([
            { type: "session", version: 3, id, cwd: workspace },
            { type: "message", id: "1", parentId: null, message: { role: "user", content } },
            ...(name ? [{ type: "session_info", id: "2", parentId: "1", name }] : []),
          ]),
        ),
      ),
    );

    const result = await listRecentPiSessions(path.join(sessions, "with-args.jsonl"), workspace);
    assert.ok(result);
    assert.deepEqual(
      new Map(result.map(({ sessionId, title }) => [sessionId, title])),
      new Map(cases.map(({ id, title }) => [id, title])),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions rank every directory entry before capping metadata reads", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-order-"));
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(sessions)]);
  try {
    await Promise.all(
      Array.from({ length: 501 }, (_, index) =>
        writeFile(
          path.join(sessions, `${String(index).padStart(3, "0")}.jsonl`),
          session([
            { type: "session", version: 3, id: `session-${index}`, cwd: workspace },
            { type: "message", id: "1", parentId: null, message: { role: "user", content: `Prompt ${index}` } },
          ]),
        ),
      ),
    );
    const directoryOrder = await readdir(sessions);
    const newest = path.join(sessions, directoryOrder.at(-1)!);
    const future = new Date(Date.now() + 60_000);
    await utimes(newest, future, future);

    const result = await listRecentPiSessions(newest, workspace, 1);
    assert.ok(result);
    assert.equal(result[0]?.path, newest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions validate workspace headers before limiting candidates", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-workspace-cap-"));
  const workspace = path.join(root, "workspace");
  const otherWorkspace = path.join(root, "other");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(otherWorkspace), mkdir(sessions)]);
  try {
    const matching = path.join(sessions, "matching.jsonl");
    await writeFile(
      matching,
      session([
        { type: "session", version: 3, id: "matching", cwd: workspace },
        { type: "message", id: "1", parentId: null, message: { role: "user", content: "Matching prompt" } },
      ]),
    );
    await Promise.all(
      Array.from({ length: 501 }, (_, index) =>
        writeFile(
          path.join(sessions, `foreign-${String(index).padStart(3, "0")}.jsonl`),
          session([
            { type: "session", version: 3, id: `foreign-${index}`, cwd: otherWorkspace },
            { type: "message", id: "1", parentId: null, message: { role: "user", content: `Foreign ${index}` } },
          ]),
        ),
      ),
    );
    const old = new Date(Date.now() - 60_000);
    await utimes(matching, old, old);

    const result = await listRecentPiSessions(matching, workspace, 1);
    assert.ok(result);
    assert.equal(result[0]?.path, matching);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions bound inspections of empty candidates", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-empty-cap-"));
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(sessions)]);
  try {
    const matching = path.join(sessions, "matching.jsonl");
    await writeFile(
      matching,
      session([
        { type: "session", version: 3, id: "matching", cwd: workspace },
        { type: "message", id: "1", parentId: null, message: { role: "user", content: "Matching prompt" } },
      ]),
    );
    await Promise.all(
      Array.from({ length: 1_024 }, (_, index) =>
        writeFile(path.join(sessions, `empty-${String(index).padStart(4, "0")}.jsonl`), ""),
      ),
    );
    await utimes(matching, new Date(0), new Date(0));

    const result = await listRecentPiSessions(matching, workspace, 1);
    assert.deepEqual(result, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions recover a bounded prompt before a large image and skip invalid files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-bounds-"));
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(sessions)]);
  try {
    const large = path.join(sessions, "large.jsonl");
    const invalid = path.join(sessions, "invalid.jsonl");
    const header = JSON.stringify({ type: "session", version: 3, id: "large-id", cwd: workspace });
    const largeMessage = JSON.stringify({
      type: "message",
      id: "1",
      parentId: null,
      message: {
        role: "user",
        content: [
          { type: "text", text: "Describe this image" },
          { type: "image", data: "a".repeat(300_000), mimeType: "image/png" },
        ],
      },
    });
    await writeFile(large, `${header}\n${largeMessage}\n`);
    await writeFile(invalid, "not-json\n");

    const result = await listRecentPiSessions(large, workspace, 1);
    assert.ok(result);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.title, "Describe this image");
    assert.equal(await listRecentPiSessions(large, path.join(root, "missing")), undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recent Pi sessions find the latest name between oversized records", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-session-name-"));
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  await Promise.all([mkdir(workspace), mkdir(sessions)]);
  try {
    const named = path.join(sessions, "named.jsonl");
    const image = (marker: string) => ({ type: "image", data: marker.repeat(300_000), mimeType: "image/png" });
    await writeFile(
      named,
      session([
        { type: "session", version: 3, id: "named-id", cwd: workspace },
        {
          type: "message",
          id: "1",
          parentId: null,
          message: { role: "user", content: [{ type: "text", text: "Initial prompt" }, image("a")] },
        },
        { type: "session_info", id: "2", parentId: "1", name: "Middle name" },
        {
          type: "message",
          id: "3",
          parentId: "2",
          message: { role: "user", content: [{ type: "text", text: "Later prompt" }, image("b")] },
        },
      ]),
    );

    let result = await listRecentPiSessions(named, workspace, 1);
    assert.ok(result);
    assert.equal(result[0]?.title, "Middle name");

    const bounded = path.join(sessions, "bounded.jsonl");
    await writeFile(
      bounded,
      session([
        { type: "session", version: 3, id: "bounded-id", cwd: workspace },
        { type: "message", id: "1", parentId: null, message: { role: "user", content: "Bounded prompt" } },
        { type: "session_info", id: "2", parentId: "1", name: "Out of budget" },
        {
          type: "message",
          id: "3",
          parentId: "2",
          message: { role: "user", content: [{ type: "text", text: "Later prompt" }, image("c"), image("d")] },
        },
      ]),
    );
    result = await listRecentPiSessions(bounded, workspace, 1);
    assert.ok(result);
    assert.equal(result[0]?.title, "Bounded prompt");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
