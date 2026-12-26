// Per-session stdio MCP adapter. No test plan or model calls live here.
"use strict";
const { createInterface } = require("node:readline");
const [origin, token] = process.argv.slice(2);
if (origin !== "web" || !/^[a-f0-9]{32}$/.test(token)) process.exit(2);
const publicWeb = require("./public.cjs");
const web = require("./search.cjs");
let proxy,
  actions = [],
  paused = false;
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
tool(
  "search",
  "Search the public web using a natural language query. Follow relevant result links and cite their URLs. Do not search on Google, DuckDuckGo, Bing or another search engine page. They demand human verification.",
  {
    query: string,
  },
);
tool("open", "Open a public HTTPS URL in your own browser.", { url: string });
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
async function open(url, html) {
  const u = publicWeb.destination(url);
  if (!browser?.isConnected()) {
    const { chromium } = require("playwright-core");
    proxy ??= await publicWeb.proxy();
    for (const channel of ["chrome", "msedge", undefined]) {
      try {
        browser = await chromium.launch({
          channel,
          headless: true,
          proxy,
          args: ["--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
          chromiumSandbox: true,
        });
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
    {
      await context.route("**/*", (route) => {
        try {
          publicWeb.destination(route.request().url());
        } catch {
          return route.abort();
        }
        return route.continue();
      });
      await context.routeWebSocket("**/*", (socket) => socket.close());
      context.on("page", (p) => {
        if (page && !page.isClosed() && p !== page) p.close().catch(() => {});
      });
    }
    page = await context.newPage();
    page.setDefaultTimeout(4500);
    page.on("popup", (p) => p.close().catch(() => {}));
    page.on("filechooser", (f) => f.setFiles([]).catch(() => {}));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
  }
  if (html) {
    // Local, inert result sheet. No query or snippets in the navigation URL.
    const serve = (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: html,
        headers: {
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      });
    await page.route(url, serve);
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 4000 });
    } finally {
      await page.unroute(url, serve);
    }
  } else await page.goto(u.href, { waitUntil: "domcontentloaded", timeout: 16000 });
}
async function inspect() {
  const seen = await page.evaluate(() => {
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
      if (controls.length >= 80) break;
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
      if (e.localName === "a" && e.protocol === "https:") c.href = e.href.slice(0, 800);
      if (disabled) c.disabled = true;
      if (e.matches("input[type=checkbox],input[type=radio]")) c.checked = e.checked;
      if (e.matches("select")) c.options = Array.from(e.options)
          .slice(0, 120)
          .map((o) => [o.label.slice(0, 160), o.value.slice(0, 160), o.disabled]);
      if (!secret && e.matches("textarea, input[type=text], input[type=range], select"))
        c.value = e.value.slice(0, 300);
      if (e === document.activeElement) c.focus = true;
      controls.push(c);
    }
    return {
      url: location.href.slice(0, 2000),
      title: document.title.slice(0, 300),
      viewport: [innerWidth, innerHeight],
      text: scope.innerText.trim().slice(0, 9000),
      controls,
    };
  });
  // The page runs in the same place and may replace the functions used above. Cut again out here.
  const cut = (v, depth = 0) =>
    typeof v === "string"
      ? v.slice(0, 9000)
      : Array.isArray(v)
        ? v.slice(0, 120).map((x) => cut(x, depth + 1))
        : v && typeof v === "object" && depth < 6
          ? Object.fromEntries(
              Object.entries(v)
                .slice(0, 24)
                .map(([k, x]) => [k.slice(0, 40), cut(x, depth + 1)]),
            )
          : typeof v === "number" || typeof v === "boolean"
            ? v
            : undefined;
  const view = cut(seen);
  if (!Array.isArray(view?.controls)) fail("The page could not be read.");
  while (view.controls.length && JSON.stringify(view).length > 120000) view.controls.pop();
  return view;
}
async function blocked() {
  if (!page || page.isClosed() || web.isPage(page.url()) || page.url().startsWith("chrome-error:"))
    return false;
  const text = await page.locator("body").innerText({ timeout: 2500 });
  if (
    publicWeb.challenge(text) ||
    /\/sorry\/|\/captcha[/?]/i.test(page.url()) ||
    (await page
      .locator(
        'iframe[src*="recaptcha/api2/bframe"]:visible,iframe[src*="hcaptcha"][title*="challenge"]:visible,iframe[src*="challenges.cloudflare.com"]:visible',
      )
      .count())
  ) {
    if (actions.at(-1) !== "verification") actions.push("verification");
    paused = true;

    fail(
      "Manual verification required. Stop and ask the user to verify in the Meeting Room browser viewer, then resume with browser_inspect on their next message.",
    );
  }
}
// Host-only copy checks. Project text stays in this session's memory, never in page scripts.
const filter = require("./filter.cjs").create();
async function act(name, a) {
  if (paused) fail("Waiting for the user. End your turn.");
  manual = false;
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
  for (const key of ["url", "query", "text", "option"])
    if (typeof a[key] === "string") filter.check(a[key], key === "url");
  await blocked();
  if (action === "search") {
    if (!a.query.trim() || a.query.length > 500) fail("Enter a short search query.");
    const query = a.query.trim();
    const found = await web.search(query);
    await open(found.page, web.render(query, found));
  } else if (action === "open") await open(a.url);
  else {
    if (!page || page.isClosed()) fail("No open tab.");
    publicWeb.destination(page.url());
    const el = Number.isSafeInteger(a.ref) ? page.locator('[data-mr-ref="' + a.ref + '"]') : null;
    if (el && (await el.count()) !== 1) fail("Unavailable or stale control.");
    switch (action) {
      case "click":
        if (await el.evaluate((e) => e.localName === "a" && e.protocol === "https:"))
          await open(await el.evaluate((e) => e.href));
        else await el.click();
        break;
      case "hover":
        await el.hover();
        break;
      case "fill":
        await el.fill(a.text);
        break;
      case "select":
        await el.selectOption(a.option);
        break;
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
  actions.push(action);
  {
    await page.waitForTimeout(350);
    await blocked();
    publicWeb.destination(page.url());
  }
  if (action === "screenshot") {
    const data = await page.screenshot({ type: "jpeg", quality: 85, animations: "disabled" });
    return { content: [{ type: "image", mimeType: "image/jpeg", data: data.toString("base64") }] };
  }
  return { content: [{ type: "text", text: JSON.stringify(await inspect()) }] };
}
// Only the desktop host can request frames and forward the user's input.
let manual = false;
async function preview(input) {
  if (!page || page.isClosed()) return { state: "idle" };
  const { width, height } = page.viewportSize();
  const url = page.url();
  if (!url.startsWith("https://")) return { state: "loading" };
  if (manual && input?.url === url) {
    const { x, y, key, delta } = input;
    if (
      input.kind === "click" &&
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      x >= 0 &&
      x <= 1 &&
      y >= 0 &&
      y <= 1
    )
      await page.mouse.click(x * width, y * height);
    if (input.kind === "scroll" && Number.isFinite(delta))
      await page.mouse.wheel(0, Math.max(-850, Math.min(850, delta)));
    if (input.kind === "key" && typeof key === "string") {
      if (["Tab", "Enter", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key))
        await page.keyboard.press(key);
      else if (key.length === 1) await page.keyboard.insertText(key);
    }
  }
  const jpeg = await page.screenshot({ type: "jpeg", quality: 68, timeout: 1800 });
  if (page.url() !== url) return { state: "loading" };
  return { state: "ready", url, manual, jpeg: jpeg.toString("base64") };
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
    if (method === "protect" && input === process.stdin) {
      try {
        filter.protect(params);
        send({ id, result: { ok: true } });
      } catch {
        send({ id, result: { ok: false } });
      }
    } else if (method === "preview" && input === process.stdin) {
      try {
        send({ id, result: await preview(params) });
      } catch {
        send({ id, result: { state: "loading" } });
      }
    } else if (method === "actions" && input === process.stdin) {
      manual = paused;
      paused = false;
      send({ id, result: actions.length ? ["web", ...actions.splice(0)] : [] });
    } else if (method === "prepare" && input === process.stdin) {
      send({
        id,
        result: { tools, tab: "Independent public browser. Use browser_inspect for current state." },
      });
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
