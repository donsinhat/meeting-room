const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");

test("Muse preserves the chosen model through a failed refresh and account recovery", async (t) => {
  for (const solo of [true, false]) {
    let on = true;
    const models = [
      ...inventory().map((m) => ({ ...m, active: !solo })),
      ...["spark-1.3", "wonder-1.0"].map((id) => ({
        provider: "Muse",
        id: "muse-" + id,
        name: id,
        levels: [],
        active: true,
      })),
    ];
    const h = await fixture(t, {
      rooms: [{ name: "QA", members: [], log: [] }],
      models,
      handlers: {
        refresh: () =>
          on
            ? { models, confirmed: { Muse: true } }
            : {
                models: models.map((m) => (m.provider === "Muse" ? { ...m, active: false } : m)),
                errors: { Muse: { code: "auth", error: "login" } },
              },
      },
    });
    h.w.add();
    h.fill("#modelProvider", "Muse", "change");
    h.fill("#modelChoice", "7", "change");
    for (on of [false, false, true]) {
      h.click('dialog [onclick="refresh();add()"]');
      await h.settle();
      assert.equal(h.q("#modelProvider")?.value, "Muse");
      assert.equal(h.q("#include").disabled, !on);
    }
    assert.equal(h.q("#modelChoice").value, "7");
    h.click("#include");
    await h.settle();
    assert.deepEqual(h.data.rooms[0].members, [7]);
  }
});
