// Per-session stdio MCP adapter. No test plan or model calls live here.
"use strict";
const { createInterface } = require("node:readline");
const [origin, token] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin) || !/^[a-f0-9]{32}$/.test(token)) process.exit(2);
const root = origin + "/";
const wsUrl = origin.replace("http:", "ws:") + "/ws";
const tools = [];
const ref = { type: "integer", minimum: 1, description: "Control reference from the current page" };
const number = { type: "integer" };
const string = { type: "string" };
function tool(name, description, properties = {}) {
  tools.push({
    name: "browser_" + name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  });
}
tool("open", "Open the local Meeting Room URL in a real, independent Chromium session.", {
  url: string,
});
tool("inspect", "Read visible text, control references and layout in the open tab.");
tool("screenshot", "See the current viewport of the open tab.");
tool("click", "Click a control.", { ref });
tool("hover", "Move the pointer over a control.", { ref });
tool("fill", "Set text in an editable field.", { ref, text: string });
tool("select", "Choose a dropdown option by label or value.", { ref, option: string });
tool("key", "Press a navigation key.", {
  key: {
    type: "string",
    enum: [
      "Enter",
      "Escape",
      "Space",
      "Tab",
      "Shift+Tab",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
      "PageUp",
      "PageDown",
      "Backspace",
    ],
  },
});
tool("resize", "Set the viewport size in CSS pixels.", { width: number, height: number });
tool("scroll", "Scroll vertically in CSS pixels.", { delta: number });
tool("drag", "Drag a control by an offset in CSS pixels.", { ref, dx: number, dy: number });

let browser, page;
const fail = (msg) => {
  throw new Error(msg);
};
async function close() {
  const b = browser;
  page = browser = undefined;
  if (b) await b.close().catch(() => {});
}
async function open(url) {
  const u = new URL(url);
  if (
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    ![origin, origin.replace("127.0.0.1", "localhost")].includes(u.origin)
  )
    fail("Only this local Meeting Room URL is available.");
  if (!browser?.isConnected()) {
    const { chromium } = require("playwright-core");
    for (const channel of ["chrome", "msedge", undefined]) {
      try {
        browser = await chromium.launch({ channel, headless: true, chromiumSandbox: true });
        break;
      } catch {}
    }
    if (!browser?.isConnected()) fail("No available Chrome, Edge or Chromium installation.");
  }
  if (!page || page.isClosed()) {
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
      viewport: { width: 1366, height: 850 },
      locale: "ar-SA",
    });
    await context.route("**/*", (route) => {
      const r = route.request();
      return r.method() === "GET" && [root, origin + "/favicon.ico"].includes(r.url())
        ? route.continue()
        : route.abort();
    });
    // Never forward an unscoped socket. The Rust server selects an isolated
    // SQLite database for this session and handles the normal app protocol.
    await context.routeWebSocket("**/*", (client) => {
      if (client.url() !== wsUrl) return client.close();
      const remote = client.connectToServer();
      client.onMessage((raw) => {
        let req;
        try {
          req = JSON.parse(raw);
        } catch {
          return client.close();
        }
        if (!req || typeof req !== "object" || Array.isArray(req)) return client.close();
        remote.send(JSON.stringify({ ...req, visit: token }));
      });
    });
    page = await context.newPage();
    page.setDefaultTimeout(4500);
    page.on("popup", (p) => p.close().catch(() => {}));
    page.on("filechooser", (f) => f.setFiles([]).catch(() => {}));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
  }
  await page.goto(root, { waitUntil: "domcontentloaded", timeout: 18000 });
  await page.waitForFunction(
    () => document.querySelector("h1")?.textContent || document.querySelector("#alert")?.textContent,
    null,
    { timeout: 16000 },
  );
  if (!(await page.locator("h1").textContent())) fail("The session could not load.");
}
async function record(action) {
  return page.evaluate(
    (action) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket("ws://" + location.host + "/ws");
        ws.onopen = () => ws.send(JSON.stringify({ op: "record", action }));
        ws.onmessage = (e) => {
          const result = JSON.parse(e.data);
          ws.close();
          result.ok ? resolve(true) : reject();
        };
        ws.onerror = ws.onclose = () => reject();
      }),
    action,
  );
}
async function inspect() {
  return page.evaluate(() => {
    const scope = document.querySelector("dialog[open]") || document.body;
    const controls = [];
    document.querySelectorAll("[data-mr-ref]").forEach((e) => e.removeAttribute("data-mr-ref"));
    const clean = (t) =>
      String(t || "")
        .replace(/\s+/g, " ")
        .trim();
    for (const e of scope.querySelectorAll(
      "button, textarea, input, select, a, [role=button], [role=tab], [role=separator], [tabindex], summary",
    )) {
      const b = e.getBoundingClientRect(),
        style = getComputedStyle(e);
      if (
        !b.width ||
        !b.height ||
        style.visibility === "hidden" ||
        e.closest("[hidden],[inert]") ||
        b.right < 0 ||
        b.left > innerWidth
      )
        continue;
      const secret = e.matches("input[type=password],input[type=file],#voiceKey");
      const disabled =
        !!e.disabled || secret || e.matches("#keySave,#keyDelete,#browse,#mic,#save,[data-i=clip]");
      const r = controls.length + 1;
      if (!disabled) e.dataset.mrRef = String(r);
      const label = clean(
        e.getAttribute("aria-label") ||
          e.title ||
          e.placeholder ||
          e.labels?.[0]?.innerText ||
          (e.tagName === "SELECT" ? e.selectedOptions[0]?.text : e.innerText),
      ).slice(0, 160);
      const c = {
        ref: r,
        role: e.getAttribute("role") || (e.tagName === "INPUT" ? e.type : e.localName),
        label,
        xywh: [b.x, b.y, b.width, b.height].map(Math.round),
      };
      if (disabled) c.disabled = true;
      if (e.matches("input[type=checkbox],input[type=radio]")) c.checked = e.checked;
      if (e.matches("select")) c.options = Array.from(e.options, (o) => [o.label, o.value, o.disabled]);
      for (const state of ["pressed", "expanded", "selected", "checked"]) {
        const value = e.getAttribute("aria-" + state);
        if (value === "true" || value === "false") c[state] = value === "true";
      }
      if (e.matches("details > summary")) c.expanded = e.parentElement.open;
      // HTML text inputs may omit the type attribute. Only expose known
      // non-secret control types, without editor-only direction marks.
      if (!secret && (e.matches("textarea, input[type=range], select") || (e.tagName === "INPUT" && e.type === "text"))) {
        const text = typeof window.fieldText === "function" ? window.fieldText(e) : e.value;
        c.value = text.slice(0, 300);
      }
      if (e === document.activeElement) c.focus = true;
      controls.push(c);
    }
    return {
      url: location.href,
      title: document.title,
      viewport: [innerWidth, innerHeight],
      text: scope.innerText.trim().slice(-5500),
      controls,
    };
  });
}
async function act(name, a) {
  const spec = tools.find((t) => t.name === name);
  if (!spec) fail("Unknown tool.");
  for (const [k, v] of Object.entries(spec.inputSchema.properties)) {
    if (
      (v.type === "integer" ? !Number.isSafeInteger(a[k]) : typeof a[k] !== "string") ||
      (v.enum && !v.enum.includes(a[k]))
    )
      fail("Invalid " + k);
  }
  const action = name.slice(8);
  if (action === "open") await open(a.url);
  else {
    if (!page || page.isClosed() || page.url() !== root) fail("No open tab.");
    const el = Number.isSafeInteger(a.ref) ? page.locator('[data-mr-ref="' + a.ref + '"]') : null;
    if (el && (await el.count()) !== 1) fail("Unavailable or stale control.");
    switch (action) {
      case "click":
        await el.click();
        break;
      case "hover":
        await el.hover();
        break;
      case "fill":
        await el.fill(a.text);
        break;
      case "select": {
        const option = await el.evaluate(
          (e, v) => Array.from(e.options || []).find((o) => o.value === v || o.label === v)?.value,
          a.option,
        );
        if (option === undefined) fail("Unavailable option.");
        await el.selectOption(option);
        break;
      }
      case "drag": {
        const b = await el.boundingBox();
        const x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        try {
          await page.mouse.move(x + a.dx, y + a.dy, { steps: 10 });
        } finally {
          await page.mouse.up();
        }
        break;
      }
      case "scroll":
        await page.mouse.wheel(0, a.delta);
        break;
      case "resize":
        if (a.width < 220 || a.width > 3840 || a.height < 300 || a.height > 3000)
          fail("Invalid viewport dimensions.");
        await page.setViewportSize({ width: a.width, height: a.height });
        break;
      case "key":
        await page.keyboard.press(a.key);
        break;
    }
  }
  await record(action);
  if (action === "screenshot") {
    const data = await page.screenshot({ type: "jpeg", quality: 85, animations: "disabled" });
    return { content: [{ type: "image", mimeType: "image/jpeg", data: data.toString("base64") }] };
  }
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  );
  return { content: [{ type: "text", text: JSON.stringify(await inspect()) }] };
}
async function main(input, output) {
  const send = (msg) => output.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.id == null) continue;
    const { id, method, params } = msg;
    if (method === "prepare" && input === process.stdin) {
      try {
        await open(root);
        send({ id, result: { tools, tab: await inspect() } });
      } catch (e) {
        const code = e.message?.includes("No available Chrome")
          ? -32002
          : e.name === "TimeoutError"
            ? -32003
            : e.message?.includes("session could not load")
              ? -32004
              : -32001;
        send({ id, error: { code, message: "Failed to open the application" } });
      }
    } else if (method === "initialize")
      send({
        id,
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "meeting_browser", version: "1.0.0" },
        },
      });
    else if (method === "ping") send({ id, result: {} });
    else if (method === "resources/list") send({ id, result: { resources: [] } });
    else if (method === "resources/templates/list") send({ id, result: { resourceTemplates: [] } });
    else if (method === "tools/list") send({ id, result: { tools } });
    else if (method === "tools/call") {
      try {
        send({ id, result: await act(params.name, params.arguments || {}) });
      } catch (e) {
        send({
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: (e?.message || "Browser action failed.").split("\n")[0].slice(0, 180),
              },
            ],
          },
        });
      }
    } else send({ id, error: { code: -32601, message: "Method not found" } });
  }
}
// The ACP client uses a separate stdio process. Forward its MCP calls to
// the same tab the desktop host opened, without publishing a TCP listener.
const mode = process.argv[4];
const pipe =
  process.platform === "win32"
    ? "\\\\.\\pipe\\meeting-room-" + token
    : require("node:path").join(require("node:os").tmpdir(), "meeting-room-" + token + ".sock");
const net = require("node:net");
if (mode === "--relay") {
  const socket = net.createConnection(pipe);
  socket.on("error", () => process.exit(1));
  socket.on("close", () => process.exit());
  process.stdin.pipe(socket).pipe(process.stdout);
} else {
  let listener;
  if (mode === "--serve")
    listener = net
      .createServer((s) => {
        s.on("error", () => s.destroy());
        main(s, s).catch(() => s.destroy());
      })
      .listen(pipe);
  const stop = () => {
    listener?.close();
    close().finally(() => process.exit());
  };
  process.once("SIGTERM", stop);
  main(process.stdin, process.stdout).finally(stop);
}
