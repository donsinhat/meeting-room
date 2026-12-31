const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
function fire(h, type, files, where = "#message") {
  const e = new h.w.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", {
    value: { files: files || [], types: files ? ["Files"] : ["text/plain"] },
  });
  h.q(where).dispatchEvent(e);
  return e;
}
test("File drops preserve typed drafts, do not navigate or send, and append exactly once", async (t) => {
  const h = await fixture(t);
  h.fill("#message", "مسودة A-12");
  const files = Array.from({ length: 14 }, (_, i) => ({ name: "ملف-" + i + ".pdf", size: 300000 + i }));
  assert.equal(fire(h, "dragover", null).defaultPrevented, false);
  assert.equal(fire(h, "dragenter", files, "#feed").defaultPrevented, true);
  assert.ok(h.q(".fileDropHint"));
  assert.equal(fire(h, "dragover", files).dataTransfer.dropEffect, "copy");
  assert.equal(fire(h, "drop", files).defaultPrevented, true);
  assert.ok(!h.q(".fileDropHint"));
  assert.equal(h.all("#attached button").length, 14);
  assert.equal(h.q("#message").value, "مسودة A-12");
  h.click("#attached button");
  fire(h, "drop", [{ name: "video.mp4", size: 0 }], "#thread");
  assert.equal(h.all("#attached button").length, 14);
  assert.match(h.q("#attached").textContent, /video.mp4/);
  assert.equal(h.live.length, 0);
});
test("Cancel clears drag state, and isolated meetings block external files", async (t) => {
  const h = await fixture(t);
  fire(h, "dragenter", []);
  fire(h, "dragleave", []);
  assert.equal(h.q(".fileDropHint"), null);
  const isolated = await fixture(t, { isolated: true });
  assert.equal(fire(isolated, "drop", [{ name: "abc.pdf" }]).defaultPrevented, true);
  assert.equal(isolated.all("#attached button").length, 0);
});
test("Astra recovers on the second inventory without switching model or sending a message", async (t) => {
  let n = 0;
  const items = inventory();
  items[2].active = false;
  const h = await fixture(t, {
    rooms: [{ name: "test", members: [2] }],
    models: items,
    handlers: { refresh: () => ({ models: ++n === 1 ? items : inventory() }) },
  });
  assert.equal(n, 2);
  assert.equal(h.live.length, 0);
  await h.send("hello");
  assert.deepEqual(
    h.live.map((x) => x.modelId),
    ["gpt-6.3-astra"],
  );
});
test("Unavailability before Send keeps the exact draft and never falls back to another model", async (t) => {
  let n = 0;
  const items = inventory();
  items[2].active = false;
  const h = await fixture(t, {
    rooms: [{ name: "test", members: [2] }],
    models: items,
    handlers: { refresh: () => ({ models: ++n < 4 ? items : inventory() }) },
  });
  await h.send("هلا");
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#message").value, "هلا");
  h.click("#send");
  await h.settle();
  assert.deepEqual(
    h.live.map((x) => x.modelId),
    ["gpt-6.3-astra"],
  );
});
test("Retrying a stale Astra reply rechecks its exact model once, preserving all other replies", async (t) => {
  let n = 0;
  const items = inventory();
  items[2].active = false;
  const h = await fixture(t, {
    rooms: [
      {
        name: "test",
        members: [1, 2],
        log: [
          { user: "هلا" },
          { agent: 1, text: "done" },
          { agent: 2, source: 0, mode: "initial", error: { code: "model", error: "offline" } },
        ],
      },
    ],
    models: items,
    handlers: { refresh: () => ({ models: ++n < 3 ? items : inventory() }) },
  });
  assert.equal(h.live.length, 0);
  await h.w.retry(2);
  assert.deepEqual(
    h.live.map((x) => x.modelId),
    ["gpt-6.3-astra"],
  );
  assert.equal(h.data.rooms[0].log[1].text, "done");
});
test("Changes to a draft while checking an offline recipient cancel the pending send", async (t) => {
  let n = 0,
    resume;
  const items = inventory();
  items[2].active = false;
  const h = await fixture(t, {
    rooms: [{ name: "test", members: [2] }],
    models: items,
    handlers: {
      refresh: () =>
        ++n <= 2
          ? { models: items }
          : new Promise((resolve) => {
              resume = () => resolve({ models: inventory() });
            }),
    },
  });
  await h.send("first");
  h.fill("#message", "second");
  resume();
  await h.settle();
  assert.equal(h.q("#message").value, "second");
  assert.equal(h.live.length, 0);
});
test("An external drag with no exit event cannot leave the overlay stuck", async (t) => {
  const h = await fixture(t);
  fire(h, "dragover", []);
  assert.ok(h.q(".fileDropHint"));
  await new Promise((done) => setTimeout(done, 1100));
  assert.ok(!h.q(".fileDropHint"));
  assert.equal(h.all("#attached button").length, 0);
});
