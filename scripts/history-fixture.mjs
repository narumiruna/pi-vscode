import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

export function historyFixtureMessages(count = 205) {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 ? "assistant" : "user",
    timestamp: 42,
    content: [
      {
        type: "text",
        text: `History ${String(index).padStart(3, "0")} duplicate label 日本語 🐈 [.*]\n\n\`\`\`js\nliteral_code_${index}\n\`\`\``,
      },
    ],
  }));
}

// Real native frame entry point. The runner supplies historyFixture to seed its deterministic RPC
// fixture with historyFixtureMessages(), then refreshes history. It must not submit a prompt.
export async function assertNativeConversationHistory({ pi, invoke }) {
  await invoke("historyFixture", historyFixtureMessages());
  await pi.locator("#history-earlier:not([disabled])").waitFor();
  await assertHistoryControls(pi);
  await pi.locator("#history-earlier").click();
  await pi.locator("#history-status").filter({ hasText: "Earlier window" }).waitFor();
  assert.match(await pi.locator("#messages").innerText(), /History 005/);
  assert.doesNotMatch(await pi.locator("#messages").innerText(), /History 204/);
  assert.ok((await pi.locator("#messages .message").count()) <= 100);
  await pi.locator("#history-latest").click();
  // Loading also disables Latest. Wait for the replacement tail before asserting completion.
  await pi.locator("#messages").filter({ hasText: "History 204" }).waitFor();
  await pi.locator("#history-latest[disabled]").waitFor();
  assert.equal(await pi.locator("#history-search-bar").isVisible(), false);
  assert.match(await pi.locator("#messages").innerText(), /History 204/);
  return { native: "earlier/latest replacement, literal search, source, Unicode, focus" };
}

async function assertHistoryControls(frame) {
  const trigger = frame.locator("#history-search-open");
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.equal(await trigger.getAttribute("aria-controls"), "history-search-bar");
  assert.equal(await frame.locator("#history-scope").isVisible(), false);
  await trigger.focus();
  await trigger.press("Enter");
  assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  assert.equal(await frame.locator("#history-scope").isVisible(), true);
  assert.equal(await frame.locator("#history-search-bar #history-scope").count(), 1);
  assert.match(await frame.locator("#history-scope").innerText(), /current text window|current history window/);
  const input = frame.locator("#history-search-input");
  assert.equal(await input.evaluate((node) => document.activeElement === node), true);
  await input.fill("[.*]");
  assert.match(await frame.locator("#history-search-count").innerText(), /1 of 100 in this window/);
  await input.press("Enter");
  assert.match(await frame.locator("#history-search-count").innerText(), /2 of 100/);
  await input.press("Shift+Enter");
  assert.match(await frame.locator("#history-search-count").innerText(), /1 of 100/);
  await input.fill("literal_code_204");
  assert.match(await frame.locator("#history-search-count").innerText(), /1 of 1/);
  await input.fill("LITERAL_CODE_204");
  assert.equal(await frame.locator("#history-search-count").innerText(), "No matches in this window.");
  await input.fill("日本語 🐈");
  assert.match(await frame.locator("#history-search-count").innerText(), /1 of 100/);
  await input.fill("absent text");
  assert.equal(await frame.locator("#history-search-count").innerText(), "No matches in this window.");
  await input.press("Escape");
  assert.equal(await frame.locator("#history-search-bar").isVisible(), false);
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.equal(await frame.locator("#history-scope").isVisible(), false);
  assert.equal(await trigger.evaluate((node) => document.activeElement === node), true);
  await trigger.click();
  await frame.locator("#history-search-close").click();
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.equal(await trigger.evaluate((node) => document.activeElement === node), true);
}

async function assertSearchFeedback(page, send, latest) {
  const themes = ["vscode-dark", "vscode-light", "vscode-high-contrast", "vscode-high-contrast-light"];
  const widths = [169, 200, 280, 600];
  const trigger = page.locator("#history-search-open");
  const input = page.locator("#history-search-input");
  const note = page.locator("#history-search-note");
  const controls = page.locator("#history-controls");
  let layouts = 0;
  for (const theme of themes) {
    await page.evaluate((theme) => {
      document.body.className = theme;
      const light = theme.endsWith("light");
      for (const [key, value] of Object.entries({
        "font-family": "Arial",
        "font-size": "13px",
        foreground: light ? "#000000" : "#ffffff",
        descriptionForeground: light ? "#000000" : "#ffffff",
        "sideBar-background": light ? "#ffffff" : "#000000",
        "input-background": light ? "#eeeeee" : "#222222",
        "input-foreground": light ? "#000000" : "#ffffff",
        contrastBorder: light ? "#000000" : "#ffffff",
      })) {
        document.body.style.setProperty(`--vscode-${key}`, value);
      }
    }, theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      for (const history of [undefined, { ...latest.history, available: false, canNavigate: false }]) {
        await send({ ...latest, history, messages: [] });
        const before = await page.evaluate(() => window.fixturePosts.length);
        assert.equal(await controls.isVisible(), false, "empty conversation has no passive strip");
        const collapsed = await controls.evaluate((node) => ({
          height: node.getBoundingClientRect().height,
          display: getComputedStyle(node).display,
        }));
        assert.deepEqual(collapsed, { height: 0, display: "none" }, "no row, padding or border");
        if (!history && width === 280) {
          await page.screenshot({ path: path.join(tmpdir(), `pi-history-${theme}-empty.png`) });
        }
        await trigger.focus();
        await trigger.press("Enter");
        assert.equal(await note.isVisible(), true, "open updates without a host event");
        assert.equal(await page.locator("#history-search-bar #history-search-note").count(), 1);
        assert.equal(await note.innerText(), "Full history is not loaded. Search covers current text only.");
        assert.equal(await note.getAttribute("role"), null);
        assert.equal(await note.getAttribute("aria-live"), null);
        assert.equal(await input.getAttribute("aria-describedby"), "history-scope history-search-note");
        assert.equal(await input.evaluate((node) => document.activeElement === node), true);
        assert.match(await page.locator("#history-scope").innerText(), /Excludes thinking, tool details and images/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        const geometry = await note.boundingBox();
        assert.ok(geometry.width > 0 && geometry.x >= 0 && geometry.x + geometry.width <= width);
        if (!history && width === 280) {
          await page.screenshot({ path: path.join(tmpdir(), `pi-history-${theme}-search.png`) });
        }
        await input.press("Escape");
        assert.equal(await controls.isVisible(), false);
        assert.equal(await note.isVisible(), false);
        assert.equal(await input.getAttribute("aria-describedby"), "history-scope");
        assert.equal(await trigger.evaluate((node) => document.activeElement === node), true);
        await trigger.click();
        assert.equal(await note.isVisible(), true);
        await page.locator("#history-search-close").click();
        assert.equal(await controls.isVisible(), false, "Close collapses without a host event");
        assert.equal(await trigger.evaluate((node) => document.activeElement === node), true);
        assert.equal(
          await page.evaluate(() => window.fixturePosts.length), before, "note sends no host request",
        );
        layouts += 1;
      }
    }
  }
  await send({ ...latest, history: { ...latest.history, available: false, loading: true } });
  assert.match(await page.locator("#history-status").innerText(), /Loading history/);
  await trigger.click();
  assert.equal(await note.isVisible(), false);
  await input.fill("[.*]");
  await input.press("Enter");
  const result = await page.locator("#history-search-count").innerText();
  await send({ ...latest, history: { ...latest.history, available: false } });
  assert.equal(await note.isVisible(), true);
  assert.equal(await page.locator("#history-status").isVisible(), false);
  await send(latest);
  assert.equal(await note.isVisible(), false);
  assert.equal(await input.getAttribute("aria-describedby"), "history-scope");
  assert.equal(await input.inputValue(), "[.*]");
  assert.equal(await page.locator("#history-search-count").innerText(), result);
  assert.equal(await input.evaluate((node) => document.activeElement === node), true);
  await input.press("Escape");
  return layouts;
}

export async function assertHistoryBrowser(browser) {
  const { getSidebarHtml } = require("../out/vscode/views/sidebarHtml.js");
  const { renderSafeMarkdown } = require("../out/markdown.js");
  const page = await browser.newPage({ viewport: { width: 280, height: 700 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.evaluate(() => {
    window.fixturePosts = [];
    window.acquireVsCodeApi = () => ({ postMessage: (message) => window.fixturePosts.push(message) });
  });
  await page.setContent(getSidebarHtml(100000, 5000000));
  await page.evaluate(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "showSessionDetail" } }));
  });
  const all = historyFixtureMessages().map((message, index) => ({
    id: `fixture-${index}`,
    role: message.role,
    html: renderSafeMarkdown(message.content[0].text),
  }));
  const latest = {
    messages: all.slice(-100),
    runtime: { connected: true, busy: false, sessionId: "a" },
    history: {
      generation: 1,
      mode: "latest",
      start: 105,
      end: 205,
      total: 205,
      omittedBefore: 105,
      omittedAfter: 0,
      available: true,
      loading: false,
      canNavigate: true,
    },
  };
  const send = (state) => page.evaluate((state) => {
    window.dispatchEvent(new MessageEvent("message", { data: { type: "state", ...state } }));
  }, state);
  const feedbackLayouts = await assertSearchFeedback(page, send, latest);
  await send(latest);
  assert.equal(await page.locator("#history-latest").isDisabled(), true);
  assert.equal(await page.locator("#history-status").isVisible(), false);
  await assertHistoryControls(page);
  await page.locator("#history-search-open").click();
  const input = page.locator("#history-search-input");
  await input.fill("[.*]");
  await input.press("Enter");
  const beforeSource = await page.locator("#messages pre code").last().textContent();
  const start = performance.now();
  for (let index = 0; index < 20; index += 1) {
    await send({
      ...latest,
      runtime: { ...latest.runtime, busy: true },
      history: { ...latest.history, generation: 2, available: false, canNavigate: false },
      messages: [
        ...latest.messages.slice(0, -1),
        { ...latest.messages.at(-1), html: `${latest.messages.at(-1).html}<p>stream ${index}</p>` },
      ],
    });
    assert.match(await page.locator("#history-search-count").innerText(), /2 of 100/);
  }
  assert.equal(
    await page.locator("#messages pre code").last().textContent(),
    beforeSource,
    "highlights never mutate code/source",
  );
  const streamMilliseconds = performance.now() - start;
  await send(latest);
  await page.locator("#history-earlier").click();
  assert.deepEqual(await page.evaluate(() => window.fixturePosts.at(-1)), {
    type: "historyWindow",
    direction: "earlier",
    generation: 1,
  });
  await send({
    ...latest,
    messages: all.slice(5, 105),
    history: {
      ...latest.history,
      generation: 3,
      mode: "earlier",
      start: 5,
      end: 105,
      omittedBefore: 5,
      omittedAfter: 100,
    },
  });
  await input.press("Escape");
  assert.equal(await page.locator("#history-scope").isVisible(), false);
  assert.match(await page.locator("#history-status").innerText(), /Earlier window/);
  assert.equal(await page.locator("#history-latest").isEnabled(), true);
  await page.locator("#history-latest").click();
  assert.deepEqual(await page.evaluate(() => window.fixturePosts.at(-1)), {
    type: "historyWindow", direction: "latest", generation: 3,
  });
  await send({ ...latest, runtime: { ...latest.runtime, sessionId: "replacement" } });
  assert.equal(await input.inputValue(), "", "session replacement clears the search selection");
  await send({ ...latest, history: { ...latest.history, truncated: true } });
  assert.equal(await page.locator("#history-scope").isVisible(), false);
  assert.match(await page.locator("#history-status").innerText(), /omitted portions of long messages cannot be browsed/);
  for (const history of [
    { ...latest.history, mode: "earlier", loading: true },
    { ...latest.history, mode: "earlier", available: false, error: "Fixture history failure." },
  ]) {
    await send({ ...latest, history });
    assert.equal(await page.locator("#history-earlier").isDisabled(), true);
    assert.equal(await page.locator("#history-latest").isDisabled(), true);
    assert.equal(await page.locator("#history-status").isVisible(), Boolean(history.loading));
    if (history.loading) assert.match(await page.locator("#history-status").innerText(), /Loading history/);
    else {
      await send({
        ...latest, history, status: "Pi completed · History refresh failed", historyRecoveryAvailable: true,
      });
      await page.evaluate(() => window.dispatchEvent(new MessageEvent("message", {
        data: { type: "notice", level: "error", message: "Session restoration failed.", outputAvailable: true },
      })));
      assert.equal(await page.locator("#history-controls").isVisible(), false);
      assert.match(await page.locator("#status").innerText(), /History refresh failed/);
      assert.equal(await page.locator("#refresh-history").isVisible(), true);
      assert.equal(await page.locator("#refresh-history").isEnabled(), true);
      assert.match(await page.locator("#notice").innerText(), /Session restoration failed/);
      assert.equal(
        await page.getByRole("button", { name: "Show Output", exact: true }).isVisible(), true,
      );
      assert.equal(await page.locator("#notice [data-notice-dismiss]").count(), 0);
      await page.locator("#history-search-open").click();
      assert.equal(await page.locator("#history-search-note").isVisible(), true);
      assert.equal(await page.locator("#refresh-history").isVisible(), true);
      assert.equal(await page.locator("#notice").isVisible(), true);
      await page.locator("#history-search-close").click();
    }
  }
  for (const runtime of [
    { ...latest.runtime, busy: true },
    { ...latest.runtime, connected: false },
  ]) {
    await send({ ...latest, runtime, history: { ...latest.history, mode: "earlier" } });
    const before = await page.evaluate(() => window.fixturePosts.length);
    for (const id of ["history-earlier", "history-latest"]) {
      assert.equal(await page.locator(`#${id}`).isDisabled(), true);
      await page.locator(`#${id}`).evaluate((node) => node.click());
    }
    assert.equal(await page.evaluate(() => window.fixturePosts.length), before, "disabled actions cannot emit navigation");
  }
  const limit = {
    ...latest,
    messages: [{ id: "limit", role: "assistant", html: `<pre><code>${"x".repeat(250000)}</code></pre>` }],
  };
  const limitStart = performance.now();
  await send(limit);
  await page.locator("#history-search-open").click();
  await input.fill("x");
  const limitRenderSearchMilliseconds = Math.round(performance.now() - limitStart);
  assert.match(await page.locator("#history-search-count").innerText(), /1000\+ \(match limit\)/);
  assert.equal(await page.evaluate(() => CSS.highlights.get("pi-conversation-matches").size), 1000);
  await page.setViewportSize({ width: 200, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  await page.close();
  return {
    feedbackLayouts,
    windowMessages: 100,
    searchCharacters: 250000,
    highlights: 1000,
    streamUpdates: 20,
    streamMilliseconds: Math.round(streamMilliseconds),
    limitRenderSearchMilliseconds,
    native: "not run",
  };
}

export async function assertPublicHistoryApi(cli) {
  const { createPiRpcClient } = require("../out/pi/rpc/index.js");
  const metadata = JSON.parse(await readFile(path.resolve(cli, "../../package.json"), "utf8"));
  const root = await mkdtemp(path.join(tmpdir(), "pi-history-public-contract-"));
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    PI_CODING_AGENT_DIR: path.join(root, "agent"),
    PI_OFFLINE: "1",
    PI_SKIP_VERSION_CHECK: "1",
    PI_TELEMETRY: "0",
  };
  await mkdir(env.PI_CODING_AGENT_DIR);
  const args = [
    path.resolve(cli),
    "--offline",
    "--no-mcp",
    "--no-extensions",
    "--no-skills",
    "--no-prompt-templates",
    "--no-context-files",
  ];
  const timestamp = new Date(0).toISOString();
  const session = (messages) =>
    [
      { type: "session", version: 3, id: "history-fixture-session", timestamp, cwd: root },
      ...messages.map((message, index) => ({
        type: "message",
        id: `entry-${index}`,
        parentId: index ? `entry-${index - 1}` : null,
        timestamp,
        message,
      })),
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n") + "\n";
  const run = async (messages, action) => {
    const sessionPath = path.join(root, "history.jsonl");
    await writeFile(sessionPath, session(messages));
    const client = createPiRpcClient({
      executablePath: process.execPath,
      executableArgs: args,
      cwd: root,
      env,
      unsetEnv: Object.keys(process.env).filter((key) => !(key in env)),
      sessionPath,
      requestTimeoutMs: 10000,
    });
    try {
      await client.start();
      await action(client);
    } finally {
      await client.stop();
    }
  };
  try {
    const values = historyFixtureMessages();
    await run(values, async (client) => {
      const actual = await client.getMessages();
      assert.equal(actual.length, 205);
      assert.deepEqual(actual[0], values[0]);
      assert.deepEqual(actual.at(-1), values.at(-1));
    });
    await run([{ role: "user", timestamp: 0, content: "x".repeat(5 * 1024 * 1024) }], async (client) => {
      await assert.rejects(client.getMessages(), /5 MiB/);
    });
    return {
      version: metadata.version,
      messages: 205,
      source: "public get_messages returns complete active branch",
      frameLimit: "unchanged 5 MiB; oversized response rejected",
      modelCalls: 0,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--public-api")
    console.log("PI_HISTORY_PUBLIC_API", JSON.stringify(await assertPublicHistoryApi(process.argv[3])));
  else if (process.argv[2] === "--browser") {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ headless: true });
    try {
      console.log("PI_HISTORY_BROWSER", JSON.stringify(await assertHistoryBrowser(browser)));
    } finally {
      await browser.close();
    }
  } else throw new Error("Use --browser or --public-api /path/to/pi/dist/cli.js");
}
