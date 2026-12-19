import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { browserPlatformArgs } from "./test-browser-platform.mjs";
import { assertExtensionUi } from "./extension-ui-fixture.mjs";
import { assertInterface } from "./interface-fixture.mjs";
import { assertSessionsLayout } from "./sessions-layout-fixture.mjs";
import { assertDiscoveryWrapBrowser } from "./discovery-wrap-fixture.mjs";
import { assertHistoryBrowser } from "./history-fixture.mjs";
import { assertComposerDraftRecovery } from "./draft-fixture.mjs";
import { assertRichContent, richFixture } from "./rich-content-fixture.mjs";
import { assertStreamedRichContent } from "./rich-stream-fixture.mjs";
import { assertComposerFileCompletion } from "./completion-fixture.mjs";
import { assertThinkingBrowser } from "./thinking-fixture.mjs";
import { assertPanelInteractions } from "./panel-interaction-fixture.mjs";
import { assertConcurrentSessions } from "./concurrent-sessions-fixture.mjs";
import { assertSidebarConcurrency } from "./sidebar-concurrency-fixture.mjs";
import thinkingFixture from "./fixtures/thinking.cjs";

const require = createRequire(import.meta.url);
const { getSidebarHtml } = require("../out/vscode/views/sidebarHtml.js");
const { renderSafeMarkdown, escapeHtml } = require("../out/markdown.js");
const { piMessageThinking } = require("../out/piMessages.js");

import { assertDirectShellInterface } from "./direct-shell-fixture.mjs";
const { formatBashExecutionText } = require("../out/directShell.js");
const server = createServer(async (request, response) => {
  try {
    const name = request.url?.slice(1) ?? "";
    if (!/^(?:rich-content\.(?:js|css)|mermaid\.js|fonts\/KaTeX_[A-Za-z0-9_-]+\.(?:woff2?|ttf))$/.test(name)) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader(
      "Content-Type",
      name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".css") ? "text/css" : "font/woff2",
    );
    response.end(await readFile(`out/rich-content/${name}`));
  } catch {
    response.writeHead(500).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, args: browserPlatformArgs() });
  console.log("PI_SIDEBAR_CONCURRENCY_BROWSER_EVIDENCE", JSON.stringify(await assertSidebarConcurrency(browser, getSidebarHtml, renderSafeMarkdown, origin)));
  console.log(
    "PI_CONCURRENT_SESSIONS_BROWSER_EVIDENCE",
    JSON.stringify(await assertConcurrentSessions(browser, getSidebarHtml, renderSafeMarkdown, origin)),
  );
  console.log(
    "PI_INTERFACE_BROWSER_EVIDENCE",
    JSON.stringify(await assertInterface(browser, getSidebarHtml, renderSafeMarkdown)),
  );
  console.log("PI_SESSIONS_LAYOUT_BROWSER_EVIDENCE", JSON.stringify(await assertSessionsLayout(browser, getSidebarHtml)));
  console.log("PI_DISCOVERY_WRAP_BROWSER_EVIDENCE", JSON.stringify(await assertDiscoveryWrapBrowser(browser, getSidebarHtml, renderSafeMarkdown)));
  console.log("PI_HISTORY_BROWSER_EVIDENCE", JSON.stringify(await assertHistoryBrowser(browser)));
  console.log("PI_DRAFT_BROWSER_EVIDENCE", JSON.stringify(await assertComposerDraftRecovery(browser, getSidebarHtml)));
  console.log("PI_EXTENSION_UI_BROWSER_EVIDENCE", JSON.stringify(await assertExtensionUi(browser, getSidebarHtml)));
  console.log("PI_COMPLETION_BROWSER_EVIDENCE", JSON.stringify(await assertComposerFileCompletion(browser, getSidebarHtml)));
  console.log("PI_SHELL_BROWSER_EVIDENCE", JSON.stringify(await assertDirectShellInterface(browser, getSidebarHtml, formatBashExecutionText, escapeHtml)));
  const page = await browser.newPage({ viewport: { width: 600, height: 800 } });
  const errors = [];
  const external = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/*", (route) => {
    if (!route.request().url().startsWith(origin)) {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  const html = getSidebarHtml(100000, 5000000, {
    source: origin,
    script: `${origin}/rich-content.js`,
    style: `${origin}/rich-content.css`,
    mermaidScript: `${origin}/mermaid.js`,
  });
  console.log("PI_RICH_STREAM_BROWSER_EVIDENCE", JSON.stringify(await assertStreamedRichContent(browser, html, renderSafeMarkdown, origin)));
  console.log("PI_PANEL_INTERACTION_BROWSER_EVIDENCE", JSON.stringify(await assertPanelInteractions(
    browser, html, renderSafeMarkdown, origin,
  )));
  console.log("PI_THINKING_BROWSER_EVIDENCE", JSON.stringify(await assertThinkingBrowser(
    browser, html, renderSafeMarkdown, piMessageThinking, thinkingFixture,
  )));
  // The browser runner uses the real sidebar document and renderer; only VS Code IPC is simulated.
  await page.addInitScript(() => {
    window.acquireVsCodeApi = () => ({ postMessage() {} });
  });
  await page.goto(origin);
  await page.evaluate(() => {
    window.acquireVsCodeApi = () => ({ postMessage() {} });
  });
  await page.setContent(html);
  await page.waitForFunction(() => Boolean(window.piRichContent));
  await page.evaluate(() => {
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (event) => window.violations.push(event.violatedDirective));
    window.dispatchEvent(new MessageEvent("message", { data: { type: "showSessionDetail" } }));
  });
  const send = (markdown) =>
    page.evaluate((rendered) => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "state",
            status: "Ready",
            runtime: { connected: true, busy: false },
            messages: [{ id: "answer", role: "assistant", html: rendered }],
          },
        }),
      );
    }, renderSafeMarkdown(markdown));
  // Tools appear at their chronological message positions and start collapsed.
  const sendTools = (tools) =>
    page.evaluate((value) => {
      const messages = [
        { id: "thinking", role: "assistant", html: "", thinking: [{ contentIndex: 0, text: "Inspect the project." }] },
        ...value.flatMap((tool, index) => [
          { id: `tool-${tool.id}`, role: "tool", html: "", tool },
          { id: `step-${index}`, role: "assistant", html: `<p>Step ${index + 1}</p>` },
        ]),
      ];
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "state", runtime: { connected: true, busy: true }, messages },
      }));
    }, tools);
  const runningTools = ["success", "error", "manual-open", "manual-closed"].map((id) => ({
    id, name: "bash", status: "running", input: "npm test", output: id === "manual-open" ? "line\n".repeat(200) : "Running",
  }));
  await sendTools(runningTools);
  const toolRows = page.locator(".tool");
  assert.deepEqual(await toolRows.evaluateAll((nodes) => nodes.map((node) => node.open)), [false, false, false, false]);
  assert.equal(await page.locator("#tools-group").count(), 0);
  assert.deepEqual(await page.locator("#messages > article").evaluateAll((nodes) => nodes.map((node) => node.messageId)),
    ["thinking", "tool-success", "step-0", "tool-error", "step-1", "tool-manual-open", "step-2", "tool-manual-closed", "step-3"]);
  const manualToggle = toolRows.nth(2).locator(":scope > summary");
  await manualToggle.focus();
  await page.keyboard.press("Enter");
  assert.equal(await toolRows.nth(2).evaluate((node) => node.open), true);
  const toolOutput = toolRows.nth(2).locator(".tool-section").nth(1);
  assert.ok(await toolOutput.locator(":scope > pre").evaluate((node) => node.getBoundingClientRect().height <= 102));
  assert.equal(await toolOutput.locator(":scope > pre").evaluate((node) => getComputedStyle(node).overflowY), "hidden");
  await toolOutput.locator(".tool-full > summary").click();
  assert.equal(await toolOutput.locator(".tool-full > pre").evaluate((node) => getComputedStyle(node).overflowY), "visible");
  await toolRows.nth(3).locator(":scope > summary").focus();
  await page.keyboard.press("Space");
  assert.equal(await toolRows.nth(3).evaluate((node) => node.open), true);
  await page.keyboard.press("Space");
  assert.equal(await toolRows.nth(3).evaluate((node) => node.open), false);
  const completedTools = runningTools.map((tool) => ({
    ...tool, status: tool.id === "error" ? "error" : "success", output: "Finished",
  }));
  const nextTool = { ...runningTools[0], id: "next" };
  await sendTools([...completedTools, nextTool]);
  assert.deepEqual(await toolRows.evaluateAll((nodes) => nodes.map((node) => node.open)), [false, false, true, false, false]);
  assert.equal(await toolRows.nth(3).locator(":scope > summary").evaluate((node) => node === document.activeElement), true);
  await sendTools([...completedTools, { ...nextTool, output: "More output" }]);
  assert.deepEqual(await toolRows.evaluateAll((nodes) => nodes.map((node) => node.open)), [false, false, true, false, false]);
  assert.equal(await toolRows.nth(3).locator(":scope > summary").evaluate((node) => node === document.activeElement), true);
  await page.locator("#history-search-open").click();
  await page.locator("#history-search-input").fill("npm test");
  assert.equal(await page.locator("#history-search-count").innerText(), "No matches in this window.");
  await page.locator("#history-search-close").click();
  for (const theme of ["vscode-light", "vscode-dark", "vscode-high-contrast", "vscode-high-contrast-light"]) {
    await page.evaluate((name) => { document.body.className = name; }, theme);
    await page.setViewportSize({ width: 280, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await page.setViewportSize({ width: 600, height: 800 });
  console.log("PI_TOOL_DISCLOSURE_BROWSER_EVIDENCE chronological collapsed tools; keyboard, focus and theme checks: passed");

  await send(richFixture);
  const evidence = await assertRichContent(page).catch(async (error) => {
    console.error(errors, await page.locator(".content").innerHTML());
    throw error;
  });
  for (const name of ["vscode-light", "vscode-dark", "vscode-high-contrast", "vscode-high-contrast-light"]) {
    await page.evaluate((value) => {
      document.body.className = value;
    }, name);
    await page.locator(".mermaid-preview svg").nth(1).waitFor();
    for (const width of [280, 900]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
  }
  const longCell = "x".repeat(300);
  await send(`| Long |\n| --- |\n| ${longCell} |\n\n\`\`\`unknown\n${longCell}\n\`\`\`\n\n$$${"x+".repeat(150)}y$$`);
  await page.setViewportSize({ width: 280, height: 800 });
  for (const selector of [".content table", ".content pre", ".content .katex-display"]) {
    const geometry = await page.locator(selector).evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
      overflow: getComputedStyle(element).overflowX,
    }));
    assert.equal(geometry.overflow, "auto");
    assert.ok(geometry.client <= 280);
    assert.ok(geometry.scroll > geometry.client, `${selector} must retain horizontally scrollable content`);
  }
  await send(richFixture);
  await page.locator(".mermaid-preview svg").nth(1).waitFor();
  // Tab navigation is real browser focus, not a fake-DOM assertion.
  await page.locator(".content a").focus();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Documentation");
  await page.keyboard.press("Tab");
  assert.notEqual(await page.evaluate(() => document.activeElement?.textContent), "Documentation");
  await send(richFixture + "\n\n" + Array.from({ length: 30 }, (_, i) => `Paragraph ${i}.`).join("\n\n"));
  await page.locator(".mermaid-preview svg").nth(1).waitFor();
  await page.locator("#conversation").hover();
  await page.mouse.wheel(0, -10000);
  await page.waitForTimeout(100);
  await page.locator("#conversation").evaluate((element) => {
    element.scrollTop = 0;
  });
  await send(richFixture + "\n\n" + "More output.\n\n".repeat(40));
  await page.locator(".mermaid-preview svg").nth(1).waitFor();
  assert.equal(await page.locator("#conversation").evaluate((element) => element.scrollTop), 0);
  assert.deepEqual(await page.evaluate(() => window.violations), []);
  const rejected = [
    "flowchart LR\nA[Broken",
    'pie\n"Unsupported type": 1',
    `flowchart LR\n${Array.from({ length: 101 }, (_, i) => `N${i}-->N${i + 1}`).join("\n")}`,
    "flowchart LR\nclick A callback",
    "%%{init:{securityLevel:'loose'}}%%\nflowchart LR\nA-->B",
    "flowchart LR\nclassDef x fill:url(https://bad.invalid/x)",
    "flowchart LR\nA[<img src=x onerror=alert(1)>]",
    "flowchart LR\n" + "A-->B\n".repeat(121),
    "flowchart LR\nA[" + "x".repeat(8001) + "]",
  ];
  for (const source of rejected) {
    await send(`\`\`\`mermaid\n${source}\n\`\`\``);
    await page.waitForTimeout(50);
    assert.equal(await page.locator(".mermaid-preview").count(), 0);
    assert.ok((await page.locator(".content code").textContent()).length);
    assert.equal(await page.locator('.mermaid-source[aria-label="Diagram not rendered; source follows"]').count(), 1);
  }
  await send(
    '<img src="https://bad.invalid/a" onerror="window.attacked=true"><script>window.attacked=true</script>\n\n[bad](javascript:alert(1))\n\n$\\includegraphics{https://bad.invalid/a}$',
  );
  assert.equal(await page.locator(".content script, .content img, .content a").count(), 0);
  assert.deepEqual(await page.evaluate(() => window.violations), []);
  // Defense in depth: even a direct untrusted HTML insertion is sanitized. CSP can report rejected event attributes while the sanitizer parses them.
  await page.evaluate(() =>
    window.piRichContent.setContent(
      document.querySelector(".content"),
      '<svg onload="window.attacked=true"><a href="javascript:alert(1)">x</a></svg><img src="https://bad.invalid/a" onerror="window.attacked=true"><script>window.attacked=true</script>',
      () => {},
    ),
  );
  assert.equal(await page.evaluate(() => Boolean(window.attacked)), false);
  assert.equal(await page.locator(".content script, .content img, .content [onload], .content [onerror]").count(), 0);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  assert.ok((await page.evaluate(() => window.violations)).every((value) => value === "script-src-attr"));
  // Test script CSP independently from HTML sanitization.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.attacked=true";
    document.body.append(script);
  });
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => Boolean(window.attacked)), false);
  assert.ok((await page.evaluate(() => window.violations)).some((value) => value.startsWith("script-src")));
  console.log("PI_RICH_BROWSER_EVIDENCE", JSON.stringify(evidence));

  // A delayed Mermaid stub proves races, cache reuse and disposal deterministically.
  const stub = `window.piMermaid = { initialize(config){ window.mermaidTheme = config.theme; }, render(id, source){ window.renderCount=(window.renderCount||0)+1; window.renderedSource=source; return new Promise(resolve=>{ window.finishDiagram=()=>resolve({svg:'<svg xmlns="http://www.w3.org/2000/svg" id="'+id+'" aria-labelledby="'+id+'-title" aria-describedby="'+id+'-desc"><style>#'+id+'{color:red;--label:"piDiagram1";filter:url(#'+id+'-paint)} @media all { #'+id+' text {fill:rgb(1,2,3)} }</style><title id="'+id+'-title">piDiagram1 title</title><desc id="'+id+'-desc">piDiagram10 description</desc><defs><marker id="'+id+'-arrow"><path d="M0 0L1 1"/></marker><filter id="'+id+'-paint"/><linearGradient id="'+id+'-fill"/><linearGradient href="#'+id+'-fill"/></defs><path marker-end="url(#'+id+'-arrow)" style="filter:url(#'+id+'-paint)"/><use href="#'+id+'-arrow"/><text>'+source.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</text><image href="https://bad.invalid/a"/><set onbegin="window.attacked=true"/></svg>'}); if(window.autoFinish) queueMicrotask(window.finishDiagram); }); } };`;
  const stubPage = async (beforeLoad = Promise.resolve()) => {
    const page = await browser.newPage();
    await page.route(`${origin}/mermaid.js`, async (route) => {
      await beforeLoad;
      await route.fulfill({ contentType: "text/javascript", body: stub });
    });
    // Use the same nonce-only script policy as the webview; allow SVG styles for namespacing assertions.
    await page.setContent(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-race'; style-src 'unsafe-inline'">
      <div class="content"></div><script nonce="race" src="${origin}/rich-content.js" data-mermaid-script="${origin}/mermaid.js"></script>`);
    return page;
  };
  let releaseLoad;
  const race = await stubPage(new Promise((resolve) => { releaseLoad = resolve; }));
  const loading = race.waitForRequest(`${origin}/mermaid.js`);
  const diagram = renderSafeMarkdown("```mermaid\nflowchart LR\nA[piDiagram1 piDiagram10]-->B\n```");
  const renderRace = (html) => race.evaluate((value) => window.piRichContent.setContent(document.querySelector(".content"), value, () => {}), html);
  await renderRace(renderSafeMarkdown("```mermaid\nflowchart LR\nOld-->Target\n```"));
  await loading;
  assert.match(await race.locator(".mermaid-source code").textContent(), /Old-->Target/);
  await renderRace(diagram);
  await race.evaluate(() => { document.body.className = "vscode-dark"; });
  releaseLoad();
  await race.waitForFunction(() => Boolean(window.finishDiagram));
  assert.equal(await race.evaluate(() => window.mermaidTheme), "dark", "initialize for the current theme after loading");
  assert.equal(await race.evaluate(() => window.renderedSource), "flowchart LR\nA[piDiagram1 piDiagram10]-->B", "skip content replaced during load");
  await race.evaluate(() => {
    window.piRichContent.setContent(document.querySelector(".content"), "<p>Updated</p>", () => {});
    window.finishDiagram();
  });
  await race.waitForTimeout(20);
  assert.equal(await race.locator(".mermaid-preview").count(), 0);
  await race.evaluate(
    (value) => window.piRichContent.setContent(document.querySelector(".content"), value, () => {}),
    diagram,
  );
  assert.equal(await race.locator(".mermaid-preview").count(), 1);
  assert.equal(await race.evaluate(() => window.renderCount), 1, "unchanged diagrams use bounded cache");
  assert.equal(await race.locator("image, set, [onbegin]").count(), 0);
  const assertSvgReferences = async () => {
    const evidence = await race.locator(".mermaid-preview svg").evaluateAll((svgs) =>
      svgs.map((svg) => {
        const ids = new Set([...svg.querySelectorAll("[id]")].map((element) => element.id));
        ids.add(svg.id);
        const references = [];
        for (const element of [svg, ...svg.querySelectorAll("*")])
          for (const attribute of element.attributes) {
            if (attribute.localName === "href") references.push(attribute.value.slice(1));
            if (attribute.name === "aria-labelledby" || attribute.name === "aria-describedby")
              references.push(...attribute.value.split(/\s+/));
            for (const match of attribute.value.matchAll(/url\(["']?#([^"')]+)["']?\)/g)) references.push(match[1]);
          }
        return {
          ids: [...ids],
          references,
          valid: references.every((id) => ids.has(id)),
          text: svg.querySelector("text").textContent,
          title: svg.querySelector("title").textContent,
          description: svg.querySelector("desc").textContent,
          color: getComputedStyle(svg.querySelector("text")).fill,
          label: getComputedStyle(svg).getPropertyValue("--label"),
          filter: getComputedStyle(svg).filter,
        };
      }),
    );
    for (const svg of evidence) {
      assert.equal(svg.text, "flowchart LR\nA[piDiagram1 piDiagram10]-->B");
      assert.equal(svg.title, "piDiagram1 title");
      assert.equal(svg.description, "piDiagram10 description");
      assert.equal(svg.color, "rgb(1, 2, 3)", "nested CSS selectors must target the renamed SVG");
      assert.equal(svg.label.trim(), '"piDiagram1"', "CSS string values must not change");
      assert.ok(svg.valid);
      assert.ok(
        svg.references.length >= 5,
        `marker, inline style, href and ARIA references are retained: ${JSON.stringify(svg)}`,
      );
      assert.ok(
        svg.ids.some((id) => svg.filter.includes(id)),
        "CSS URL references must target the renamed filter",
      );
    }
    const ids = evidence.flatMap((svg) => svg.ids);
    assert.equal(new Set(ids).size, ids.length, "cached copies must have distinct IDs");
  };
  await assertSvgReferences();
  await race.evaluate((value) => {
    const extra = document.createElement("div");
    extra.className = "content";
    document.body.append(extra);
    window.piRichContent.setContent(extra, value, () => {});
  }, diagram);
  await race.locator(".mermaid-preview svg").nth(1).waitFor();
  await assertSvgReferences();
  await race
    .locator(".content")
    .nth(1)
    .evaluate((element) => element.remove());
  await race.evaluate((value) => {
    const replacement = document.createElement("div");
    replacement.className = "content";
    window.piRichContent.setContent(replacement, value, () => {});
    document.querySelector(".content").replaceWith(replacement);
  }, diagram);
  await race.locator(".mermaid-preview svg").waitFor();
  assert.equal(
    await race.evaluate(() => window.renderCount),
    1,
    "cached diagrams also render on detached replacement nodes",
  );
  // Replacement and disposal while a second render is in flight cannot insert output.
  await race.evaluate(
    (value) => window.piRichContent.setContent(document.querySelector(".content"), value, () => {}),
    renderSafeMarkdown("```mermaid\nflowchart LR\nC-->D\n```"),
  );
  await race.waitForFunction(() => window.renderCount === 2);
  await race.evaluate(() => {
    const content = document.querySelector(".content");
    content.remove();
    window.finishDiagram();
  });
  await race.waitForTimeout(20);
  assert.equal(await race.locator(".mermaid-preview").count(), 0);
  await race.evaluate((value) => {
    const content = document.createElement("div");
    content.className = "content";
    document.body.append(content);
    window.piRichContent.setContent(content, value, () => {});
  }, renderSafeMarkdown("```mermaid\nflowchart LR\nE-->F\n```"));
  await race.waitForFunction(() => window.renderCount === 3);
  await race.evaluate(() => {
    window.piRichContent.dispose();
    window.finishDiagram();
  });
  await race.waitForTimeout(20);
  assert.equal(await race.locator(".mermaid-preview").count(), 0);
  const bounded = await stubPage();
  const blocks = Array.from({ length: 110 }, (_, index) =>
    renderSafeMarkdown(`\`\`\`mermaid\nflowchart LR\nN${index}-->Z\n\`\`\``),
  ).join("");
  await bounded.evaluate((value) => {
    window.autoFinish = true;
    window.piRichContent.setContent(document.querySelector(".content"), value, () => {});
  }, blocks);
  await bounded.waitForFunction(() => window.renderCount === 100);
  await bounded.locator(".mermaid-preview svg").nth(99).waitFor();
  assert.equal(await bounded.locator(".mermaid-source").count(), 110);
  assert.equal(await bounded.locator(".mermaid-preview").count(), 100, "queue limit retains excess blocks as source");
  const rerender = (index) =>
    bounded.evaluate(
      (value) => window.piRichContent.setContent(document.querySelector(".content"), value, () => {}),
      renderSafeMarkdown(`\`\`\`mermaid\nflowchart LR\nN${index}-->Z\n\`\`\``),
    );
  await rerender(99);
  await bounded.locator(".mermaid-preview svg").waitFor();
  assert.equal(await bounded.evaluate(() => window.renderCount), 100, "recent entry is cached");
  await rerender(0);
  await bounded.waitForFunction(() => window.renderCount === 101);
  assert.equal(await bounded.locator(".mermaid-preview").count(), 1, "old entry is evicted from the 64-entry cache");
  console.log("PI_RICH_LIFECYCLE cache eviction, queue bound, stale update, detached session, disposal: passed");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
