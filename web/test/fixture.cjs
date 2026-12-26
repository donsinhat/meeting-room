const { JSDOM, VirtualConsole } = require("jsdom");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const source = fs.readFileSync(path.join(__dirname, "..", "room.html"), "utf8");
function inventory() {
  return [
    ["Claude", "fable", "Fable 5.2"],
    ["Claude", "opus", "Opus 5.6"],
    ["Codex", "gpt-6.3-astra", "GPT-6.3-Astra"],
    ["Claude", "sonnet", "Sonnet 5.6"],
    ["Gemini", "gemini-4-neon", "Gemini 4 Neon"],
    ["Gemini", "claude-opus", "Opus 5.6"],
  ].map(([provider, id, name], i) => ({
    provider,
    id,
    name,
    active: true,
    levels: i === 4 ? [] : ["low", "medium", "high"],
  }));
}
// Run the compiled client in memory. No browser, network, accounts, host files or microphones.
async function fixture(t, opts = {}) {
  const data = {
    rev: opts.rev ?? 0,
    rooms: opts.rooms || [],
    models: opts.models || inventory(),
    isolated: !!opts.isolated,
    version: opts.version ?? "9.8.7",
    phone: opts.phone,
    host: opts.host,
  };
  const events = [],
    live = [],
    errors = [],
    downloads = [],
    printed = [];
  const handlers = opts.handlers || {},
    watchers = new Set();
  class Channel {
    constructor() {
      this.readyState = 0;
      queueMicrotask(() => {
        if (this.readyState === 0) {
          this.readyState = 1;
          this.onopen?.();
        }
      });
    }
    close() {
      if (this.readyState < 2) {
        this.readyState = 3;
        queueMicrotask(() => this.onclose?.());
      }
    }
    push(v) {
      if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(v) });
    }
    send(input) {
      if (this.readyState !== 1) throw Error("closed");
      const msg = JSON.parse(input);
      // Following other windows is background traffic, not something the user did.
      if (msg.op !== "watch") events.push(msg);
      if (msg.op === "live") live.push(msg);
      queueMicrotask(async () => {
        if (this.readyState !== 1) return;
        try {
          if (handlers[msg.op || "decision"]) {
            const v = await handlers[msg.op || "decision"](msg, this, data);
            if (v !== undefined) this.push(v);
            return;
          }
          switch (msg.op) {
            case "watch":
              watchers.add(this);
              return this.push({ rev: data.rev, busy: false });
            case "round":
              // Like the program, a round can only start from the latest saved version.
              return this.push(
                msg.rev === data.rev
                  ? { granted: true }
                  : { code: "conflict", error: "السجل تغيّر في نافذة ثانية." },
              );
            case "load":
              return this.push(data);
            case "save":
              if (msg.rev !== data.rev)
                return this.push({ code: "conflict", error: "السجل تغيّر في نافذة ثانية." });
              data.rooms = msg.rooms;
              this.push({ rev: ++data.rev });
              for (const w of watchers) w.push({ rev: data.rev, busy: false });
              return;
            case "refresh":
              return this.push({
                models: inventory(),
                confirmed: { Claude: true, Codex: true, Gemini: true },
              });
            case "project":
              return this.push({ path: msg.path });
            case "voiceKey":
              return this.push({ configured: false });
            case "live":
              return this.push({
                text:
                  msg.mode === "poll"
                    ? '{"choice":1,"reason":"مفيد"}'
                    : msg.mode === "minutes"
                      ? "## الخلاصة\nتصويت ناجح"
                      : "رد من " + msg.i,
              });
            default:
              throw Error("unexpected request " + msg.op);
          }
        } catch (e) {
          errors.push(e);
          this.close();
        }
      });
    }
  }
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e.cause || e));
  const dom = new JSDOM(source, {
    url: "http://fixture.invalid/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(w) {
      w.WebSocket = Channel;
      w.matchMedia = () => ({ matches: false });
      w.structuredClone = structuredClone;
      Object.defineProperty(w.navigator, "language", { value: opts.system || "ar-SA" });
      w.TextEncoder = TextEncoder;
      w.TextDecoder = TextDecoder;
      w.HTMLElement.prototype.scrollIntoView = function () {};
      if (!w.HTMLDialogElement.prototype.showModal)
        w.HTMLDialogElement.prototype.showModal = function () {
          this.open = true;
        };
      if (!w.HTMLDialogElement.prototype.close)
        w.HTMLDialogElement.prototype.close = function (result = "") {
          this.returnValue = result;
          this.open = false;
          this.dispatchEvent(new w.Event("close"));
        };
      w.URL.createObjectURL = (blob) => {
        downloads.push({ blob });
        return "blob:fixture";
      };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () {
        downloads.at(-1).name = this.download;
      };
      w.print = () => printed.push(w.document.querySelector("#print")?.innerHTML);
      if (opts.prefs) w.localStorage.setItem("meeting-room-ui-v3", JSON.stringify(opts.prefs));
    },
  });
  const w = dom.window,
    doc = w.document,
    q = (s) => doc.querySelector(s),
    all = (s) => [...doc.querySelectorAll(s)];
  const check = () => {
    if (errors.length) throw errors[0];
  };
  const settle = async () => {
    for (let i = 0; i < 3; i++) await tick();
    check();
  };
  const el = (s) => {
    let n = typeof s === "string" ? q(s) : s;
    assert.ok(n, "missing element " + s + "; " + q("#alert")?.textContent);
    return n;
  };
  const click = (s) => {
    const n = el(s);
    assert.ok(!n.disabled, "disabled " + n.outerHTML.slice(0, 100));
    n.click();
    check();
  };
  const fill = (s, v, event = "input") => {
    const n = el(s);
    n.value = v;
    n.dispatchEvent(new w.Event(event, { bubbles: true }));
    check();
  };
  const key = (s, k, rest = {}) => {
    el(s).dispatchEvent(
      new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...rest }),
    );
    check();
  };
  const btn = (s, name) =>
    el(all(s + " button").find((n) => n.textContent.trim() === name || n.title === name));
  const send = async (v) => {
    fill("#message", v);
    click("#send");
    await settle();
  };
  t.after(() => {
    w.close();
    check();
  });
  await settle();
  if (!opts.loadFailure) assert.ok(q("main h1"), q("#alert")?.textContent || "No app");
  return {
    w,
    doc,
    data,
    events,
    live,
    q,
    all,
    click,
    fill,
    key,
    btn,
    send,
    settle,
    downloads,
    printed,
    watchers,
  };
}
module.exports = { fixture, inventory };
