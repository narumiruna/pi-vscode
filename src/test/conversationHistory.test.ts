import assert from "node:assert/strict";
import { ImageAssetCache } from "../imageAssets";
import {
  ConversationHistoryPages,
  type ConversationHistoryWindow,
  emptyConversationHistory,
  historyRequestIsCurrent,
} from "../vscode/views/conversationHistory";
import { installVscodeMock } from "./vscodeMock";

function cache(): ImageAssetCache {
  return new ImageAssetCache({ maxImageBytes: 100, maxTotalBytes: 1024, maxAssets: 10 });
}

function messages(count: number): unknown[] {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 ? "assistant" : "user",
    timestamp: 42,
    content: [{ type: "text", text: `Message ${index}: duplicate label 日本語 🐈 [.*]` }],
  }));
}

test("browsing pages are bounded and reject an evicted image or a different origin", () => {
  const pages = new ConversationHistoryPages();
  const window = emptyConversationHistory();
  const page = (content: string) => ({
    window,
    messages: [{ id: content.slice(0, 6), role: "user" as const, content }],
  });
  pages.bind("origin A");
  for (let index = 0; index < 4; index++) pages.remember(index, page(String(index)));
  assert.equal(
    pages.get(0, () => true),
    undefined,
  );
  assert.equal(pages.get(1, () => true)?.messages[0]?.content, "1");
  pages.remember(4, {
    window,
    messages: [
      {
        id: "image",
        role: "user",
        content: "",
        attachments: [
          {
            type: "image",
            label: "Image",
            fullLabel: "Image",
            assetId: "image",
            availability: "available",
          },
        ],
      },
    ],
  });
  assert.equal(
    pages.get(4, () => false),
    undefined,
  );
  assert.ok(pages.get(4, () => true));
  pages.remember(5, page("x".repeat(800_000)));
  assert.equal(
    pages.get(5, () => true),
    undefined,
  );
  pages.bind("origin B");
  assert.equal(
    pages.get(4, () => true),
    undefined,
  );
});

test("bounded history replaces windows with source offsets and no duplicate-label ambiguity", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const values = messages(205);
    let metadata: ConversationHistoryWindow = emptyConversationHistory();
    const options = {
      imageAssets: cache(),
      maxMessages: 100,
      maxCharacters: 250_000,
      onHistoryWindow: (window: ConversationHistoryWindow) => {
        metadata = window;
      },
    };
    const latest = convertPiMessages(values, options);
    assert.equal(latest.length, 100);
    assert.equal(metadata.start, 105);
    assert.equal(metadata.omittedBefore, 105);
    assert.equal(metadata.omittedAfter, 0);
    assert.equal(metadata.total, 205);
    const earlier = convertPiMessages(values, { ...options, historyBefore: metadata.start });
    assert.equal(earlier.length, 100);
    assert.equal(metadata.start, 5);
    assert.equal(metadata.omittedAfter, 100);
    assert.equal(metadata.mode, "earlier");
    assert.match(earlier[0]!.content, /Message 5:/);
    assert.equal(new Set(earlier.map((message) => message.id)).size, 100);
    const oldest = convertPiMessages(values, { ...options, historyBefore: metadata.start });
    assert.equal(oldest.length, 5);
    assert.equal(metadata.omittedBefore, 0);
    assert.equal(metadata.omittedAfter, 200);
    assert.deepEqual(convertPiMessages(values, options), latest);
    const overlapping = convertPiMessages(values, { ...options, historyBefore: 200 });
    const knownIds = new Map(latest.map((message) => [message.content, message.id]));
    for (const message of overlapping) {
      if (knownIds.has(message.content)) assert.equal(message.id, knownIds.get(message.content));
    }
  } finally {
    mock.restore();
  }
});

test("indexed text history preserves source cursors, display counts, duplicate IDs and truncation", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages, indexTextHistory } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const assistant = (content: unknown) => ({ role: "assistant", timestamp: 0, content });
    const user = (content: unknown) => ({ role: "user", content });
    const text = (value: string) => ({ type: "text", text: value });
    const values = [
      { role: "assistant", content: "old" }, // Missing timestamp falls back to source index 0.
      assistant(""),
      user([]),
      assistant([text(""), text("")]),
      user(" "),
      assistant([text("a"), text("")]),
      user(""),
      assistant("later"),
      user("tail"),
      assistant([]),
    ];
    const textHistory = indexTextHistory(values);
    assert.ok(textHistory);
    for (const [historyBefore, maxCharacters, start, omittedBefore, omittedAfter, truncated, assistantId] of [
      [undefined, 250_000, 7, 3, 0, false, "pi-assistant-0-2"],
      [7, 250_000, 4, 1, 2, false, "pi-assistant-0-1"],
      [4, 250_000, 0, 0, 4, false, "pi-assistant-0-0"],
      [0, 250_000, 0, 0, 5, false, undefined],
      [undefined, 2, 8, 4, 0, true, undefined],
    ] as const) {
      const convert = (indexed: boolean) => {
        let window = emptyConversationHistory();
        const page = convertPiMessages(values, {
          imageAssets: cache(),
          maxMessages: 2,
          maxCharacters,
          historyBefore,
          textHistory: indexed ? textHistory : undefined,
          onHistoryWindow: (metadata) => {
            window = metadata;
          },
        });
        return { page, window };
      };
      const indexed = convert(true);
      assert.deepEqual(indexed, convert(false));
      assert.equal(indexed.page.find(({ role }) => role === "assistant")?.id, assistantId);
      assert.deepEqual(indexed.window, {
        mode: historyBefore === undefined ? "latest" : "earlier",
        start,
        end: historyBefore ?? values.length,
        total: 5,
        omittedBefore,
        omittedAfter,
        truncated,
      });
    }
  } finally {
    mock.restore();
  }
});

test("the text history index keeps the conservative priming bounds", () => {
  const mock = installVscodeMock();
  try {
    const { indexTextHistory } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const text = (value: string) => ({ type: "text", text: value });
    const user = (content: unknown) => ({ role: "user", content });
    assert.ok(indexTextHistory(Array.from({ length: 2_000 }, () => user(""))));
    assert.equal(indexTextHistory(Array.from({ length: 2_001 }, () => user(""))), undefined);
    const parts = Array.from({ length: 32 }, () => text(""));
    assert.ok(indexTextHistory([user(parts), user("x".repeat(250_000))]));
    assert.equal(indexTextHistory([user([...parts, text("")])]), undefined);
    assert.equal(indexTextHistory([user([text("x".repeat(250_000)), text("y")])]), undefined);
    for (const value of [
      { role: "custom", content: "extension text" },
      user([text("visible"), { type: "image" }]),
      { role: "assistant", content: [{ type: "thinking", thinking: "visible thought" }] },
      user([{ type: "text", text: null }]),
    ]) {
      assert.equal(indexTextHistory([user("starts with text"), value]), undefined);
    }
  } finally {
    mock.restore();
  }
});

test("character-bound windows expose omitted long-message text and permit earlier message navigation", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const values = [...messages(110), { role: "assistant", content: [{ type: "text", text: "x".repeat(300_000) }] }];
    let metadata = emptyConversationHistory();
    const options = {
      imageAssets: cache(),
      maxMessages: 100,
      maxCharacters: 250_000,
      onHistoryWindow: (window: ConversationHistoryWindow) => {
        metadata = window;
      },
    };
    const latest = convertPiMessages(values, options);
    assert.equal(latest.length, 1);
    assert.equal(latest[0]!.content.length, 250_000);
    assert.equal(latest[0]!.truncated, true);
    assert.equal(metadata.truncated, true);
    assert.equal(metadata.start, 110);
    const earlier = convertPiMessages(values, { ...options, historyBefore: metadata.start });
    assert.equal(earlier.length, 100);
    assert.match(earlier[0]!.content, /Message 10:/);
    assert.ok(earlier.reduce((sum, message) => sum + message.content.length, 0) <= 250_000);
  } finally {
    mock.restore();
  }
});

test("history defers a whole assistant and tool source at message and character boundaries", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    for (const bounds of [
      { maxMessages: 100, maxCharacters: 250_000, laterCount: 99 },
      { maxMessages: 100, maxCharacters: 42, laterCount: 1 },
    ]) {
      const values = [
        {
          role: "assistant",
          timestamp: 42,
          content: [
            { type: "text", text: "boundary answer" },
            { type: "thinking", thinking: "boundary thought" },
            { type: "toolCall", id: "boundary", name: "read", arguments: {} },
          ],
        },
        { role: "toolResult", toolCallId: "boundary", content: [{ type: "text", text: "12345678" }] },
        ...Array.from({ length: bounds.laterCount }, () => ({ role: "user", content: "later" })),
      ];
      let metadata = emptyConversationHistory();
      const options = {
        imageAssets: cache(),
        maxMessages: bounds.maxMessages,
        maxCharacters: bounds.maxCharacters,
        onHistoryWindow: (window: ConversationHistoryWindow) => {
          metadata = window;
        },
      };
      const latest = convertPiMessages(values, options);
      assert.equal(latest.length, bounds.laterCount);
      assert.ok(latest.every((message) => message.role === "user"));
      assert.equal(metadata.start, 2, "the exclusive cursor must not point inside a split source");
      assert.equal(metadata.omittedBefore, 2, "Earlier must remain available for the answer and tool");
      const earlier = convertPiMessages(values, { ...options, historyBefore: metadata.start });
      assert.deepEqual(
        earlier.map((message) => message.role),
        ["assistant", "tool"],
      );
      assert.equal(earlier[0]?.content, "boundary answer");
      assert.equal(earlier[0]?.thinking?.[0]?.text, "boundary thought");
      assert.equal(earlier[1]?.tool?.output, "12345678");
      assert.equal(earlier[1]?.tool?.status, "success");
      assert.equal(metadata.start, 0);
      assert.equal(metadata.omittedBefore, 0);
      assert.equal(metadata.omittedAfter, bounds.laterCount);
      assert.deepEqual(convertPiMessages(values, options), latest);
    }
  } finally {
    mock.restore();
  }
});

test("Earlier reaches every assistant source without gaps when each source expands into tools", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const values = Array.from({ length: 8 }, (_, index) => ({
      role: "assistant",
      timestamp: 42,
      content: [
        { type: "text", text: `Answer ${index}` },
        { type: "toolCall", id: `call-${index}`, name: "read", arguments: {} },
      ],
    }));
    let metadata = emptyConversationHistory();
    const options = {
      imageAssets: cache(),
      maxMessages: 3,
      maxCharacters: 250_000,
      onHistoryWindow: (window: ConversationHistoryWindow) => {
        metadata = window;
      },
    };
    const latest = convertPiMessages(values, options);
    let window = latest;
    const answers: string[] = [];
    const ids = new Set<string>();
    while (true) {
      assert.deepEqual(
        window.map((message) => message.role),
        ["assistant", "tool"],
      );
      answers.unshift(window[0]!.content);
      assert.ok(!ids.has(window[0]!.id));
      ids.add(window[0]!.id);
      if (!metadata.omittedBefore) break;
      const previousStart = metadata.start;
      window = convertPiMessages(values, { ...options, historyBefore: previousStart });
      assert.ok(metadata.start < previousStart, "the Earlier cursor must move to an older source");
    }
    assert.deepEqual(
      answers,
      values.map((_, index) => `Answer ${index}`),
    );
    assert.deepEqual(convertPiMessages(values, options), latest);
  } finally {
    mock.restore();
  }
});

test("an oversized assistant source retains its answer within strict row, tool and character limits", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    const values = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "answer" },
          ...Array.from({ length: 40 }, (_, index) => ({
            type: "toolCall",
            id: `call-${index}`,
            name: "read",
            arguments: {},
          })),
        ],
      },
    ];
    for (const maxMessages of [1, 2, 100]) {
      let metadata = emptyConversationHistory();
      const result = convertPiMessages(values, {
        imageAssets: cache(),
        maxMessages,
        maxCharacters: 250_000,
        onHistoryWindow: (window) => {
          metadata = window;
        },
      });
      assert.ok(result.length <= maxMessages);
      assert.equal(result[0]?.content, "answer");
      assert.equal(result.filter((message) => message.role === "tool").length, Math.min(30, maxMessages - 1));
      assert.equal(metadata.truncated, true, "omitted tools must be reported");
    }
    const exactBudget = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "answer" },
          { type: "toolCall", id: "exact", name: "read", arguments: {} },
        ],
      },
      { role: "toolResult", toolCallId: "exact", content: [{ type: "text", text: "12345678" }] },
    ];
    const bounded = convertPiMessages(exactBudget, { imageAssets: cache(), maxMessages: 100, maxCharacters: 10 });
    assert.equal(bounded[0]?.content, "answer", "tool text must not consume the whole answer budget");
    assert.ok(
      bounded.reduce(
        (sum, message) =>
          sum + message.content.length + (message.tool?.input.length ?? 0) + (message.tool?.output?.length ?? 0),
        0,
      ) <= 10,
    );
    assert.deepEqual(convertPiMessages(values, { imageAssets: cache(), maxCharacters: 0 }), []);
  } finally {
    mock.restore();
  }
});

test("history counts only displayable entries and shares bounds with thinking and shell", () => {
  const mock = installVscodeMock();
  try {
    const { convertPiMessages } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    let metadata = emptyConversationHistory();
    const converted = convertPiMessages(
      [
        { role: "toolResult", content: [{ type: "text", text: "excluded tool details" }] },
        { role: "assistant", content: [{ type: "thinking", thinking: "visible thought" }] },
        {
          role: "bashExecution",
          command: "echo fixture",
          output: "x".repeat(300_000),
          exitCode: 0,
          cancelled: false,
          truncated: false,
        },
      ],
      {
        imageAssets: cache(),
        maxMessages: 100,
        maxCharacters: 250_000,
        onHistoryWindow: (window) => {
          metadata = window;
        },
      },
    );
    assert.equal(metadata.total, 2);
    assert.ok(
      converted.reduce(
        (sum, message) =>
          sum +
          message.content.length +
          (message.thinking ?? []).reduce((length, block) => length + block.text.length, 0),
        0,
      ) <= 250_000,
    );
    assert.equal(metadata.truncated, true);
  } finally {
    mock.restore();
  }
});

test("history action validation rejects invalid generations and directions", () => {
  const mock = installVscodeMock();
  try {
    const { isWebviewMessage } =
      require("../vscode/views/sidebarHelpers") as typeof import("../vscode/views/sidebarHelpers");
    assert.equal(isWebviewMessage({ type: "historyWindow", direction: "earlier", generation: 4 }, 100), true);
    for (const generation of [-1, NaN, Infinity, "4", 0.5]) {
      assert.equal(isWebviewMessage({ type: "historyWindow", direction: "earlier", generation }, 100), false);
    }
    assert.equal(isWebviewMessage({ type: "historyWindow", direction: "path", generation: 4 }, 100), false);
  } finally {
    mock.restore();
  }
});

test("stale origin, session, history generation and active requests cannot replace a history window", () => {
  const origin = { generation: 7, session: "session-a/client-a" };
  assert.equal(historyRequestIsCurrent(origin, { ...origin, busy: false }), true);
  assert.equal(historyRequestIsCurrent(origin, { ...origin, busy: true }), false);
  assert.equal(historyRequestIsCurrent(origin, { ...origin, generation: 8, busy: false }), false);
  assert.equal(historyRequestIsCurrent(origin, { ...origin, session: "session-b/client-b", busy: false }), false);
});
