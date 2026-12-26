const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");
test("Viewer keeps participant scope after reply and never persists images", async (t) => {
  const h = await fixture(t, {
    rooms: [{ name: "QA", members: [1, 2] }],
    handlers: {
      live: (v, ws) => {
        ws.push({ webReady: true });
        ws.owner = v.i;
        return { text: "Result", actions: v.i === 1 ? ["search", "verification"] : ["open"] };
      },
      preview: (_, ws) => ({
        preview: {
          state: "ready",
          url: "https://agent" + ws.owner + ".example.com/",
          jpeg: "private-image",
          manual: ws.owner === 1,
        },
      }),
    },
  });
  await h.send("Search");
  assert(h.live.every((m) => m.web === true));
  assert.equal(h.all(".watchEye.verify").length, 1);
  for (const i of [1, 2, 1]) {
    h.click("#eye" + i);
    await h.settle();
    assert.equal(h.q(".viewBar bdi").textContent, "agent" + i + ".example.com");
    assert.equal(h.q(".manualHint").hidden, i !== 1);
    h.q("dialog").close();
    await h.settle();
  }
  assert(!JSON.stringify(h.data).includes("private-image"));
});
test("Isolated guests have no public browser", async (t) => {
  for (const opts of [{ isolated: true }]) {
    const h = await fixture(t, opts);
    assert.equal(h.all(".watchEye").length, 0);
    await h.send("Test");
    assert(h.live.every((m) => !m.web));
  }
});
test("Five participants receive web and project together across two paths and permission modes", async (t) => {
  for (const edit of [false, true]) {
    const project = { path: edit ? "C:\\Projects\\Demo-B" : "C:\\Projects\\Demo-A", edit };
    const h = await fixture(t, {
      rooms: [{ name: "QA", members: [0, 1, 2, 3, 4], project }],
      handlers: {
        live: (v, ws) => {
          ws.push({ webReady: true });
          ws.push({ activity: "read", path: "sample.txt" });
          return { text: "file and page", actions: ["open"] };
        },
      },
    });
    assert.equal(h.all(".watchEye").length, 5);
    await h.send("Compare file with the public page");
    assert.equal(h.live.length, 5);
    for (const m of h.live) {
      assert.equal(m.web, true);
      assert.deepEqual(m.project, project);
    }
    assert.equal(h.all(".activity").length, 5);
    assert(h.all(".activity").every((el) => el.textContent.includes("المشروع والمتصفح")));
  }
});
