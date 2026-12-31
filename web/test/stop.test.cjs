const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");

test("Stop stays clickable during replies and retries, independent of the drag overlay", async (t) => {
  const sockets = [];
  const h = await fixture(t, {
    rooms: [{ name: "A", members: [2] }],
    handlers: {
      live: (_, socket) => {
        sockets.push(socket);
      },
    },
  });
  await h.send("انتظر");
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt === 2) {
      h.click(h.btn("#thread", "إعادة المحاولة"));
      await h.settle();
    }
    assert.equal(sockets.length, attempt);
    const busy = h.q("#busy");
    const stop = h.btn("#busy", "إيقاف");
    assert.equal(busy.hidden, false);
    assert.notEqual(h.w.getComputedStyle(busy).position, "fixed");
    for (const el of [busy, stop]) assert.notEqual(h.w.getComputedStyle(el).pointerEvents, "none");
    h.click(stop);
    await h.settle();
    assert.ok(busy.hidden);
    const badge = h.q('#right [data-state="2"]');
    assert.equal(badge.dataset.is, "stopped");
    assert.equal(badge.title, "توقف");
    assert.equal(sockets.at(-1).readyState, 3);
    assert.equal(h.data.rooms[0].log.at(-1).error.code, "stopped");
    assert.ok(!h.data.rooms[0].log.some((row) => row.pending));
  }
});
