const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");

const muse = {
  provider: "Muse",
  id: "muse-spark-1.3",
  name: "Muse Spark 1.3",
  active: true,
  levels: [],
};

for (const lang of [0, 1]) {
  test("Muse Code subscription, refresh and participant selection in locale " + lang, async (t) => {
    let signedIn = false;
    const h = await fixture(t, {
      prefs: { lang },
      handlers: {
        refresh: () =>
          signedIn
            ? { models: [...inventory(), muse], confirmed: { Muse: true } }
            : {
                models: inventory(),
                confirmed: { Muse: false },
                errors: { Muse: { code: "install", error: "غير مثبّتة على هذا الكمبيوتر." } },
              },
      },
    });
    assert.equal(h.w.modelStatus(), "");
    h.w.add();
    h.fill("#modelProvider", "Muse", "change");
    assert.ok(h.q("#include").hidden && h.q("#include").disabled);
    assert.ok(!h.q("#setupMuse").hidden);
    h.click("#setupMuse");
    assert.match(h.q("dialog").textContent, /muse login/);
    assert.equal(h.q('dialog input[type="password"]'), null);
    signedIn = true;
    for (let n = 0; n < 2; n++) {
      h.click('dialog [onclick="refresh()"]');
      await h.settle();
      assert.match(h.q("dialog").textContent, lang ? /Subscription connected/ : /تم التحقق من الاشتراك/);
    }
    h.q("dialog").close();
    await h.settle();
    h.w.add();
    assert.equal(h.all('#modelProvider option[value="Muse"]').length, 1);
    h.fill("#modelProvider", "Muse", "change");
    assert.match(h.q("#pickStatus").textContent, lang ? /1,024/ : /١٠٢٤/);
    assert.equal(h.q("#modelChoice").value, "6");
    h.click("#include");
    await h.settle();
    assert.deepEqual(h.data.rooms[0].members, [1, 2, 4, 6]);
    assert.equal(h.q("#eye6"), null);
    assert.ok(h.q("#eye1"));
    h.w.add();
    h.fill("#modelProvider", "Muse", "change");
    assert.ok(h.q("#include").disabled);
  });
}

test("Muse alone can discuss and see prior messages, without a browser or credentials", async (t) => {
  const models = [...inventory().map((m) => ({ ...m, active: false })), muse];
  const h = await fixture(t, {
    models,
    handlers: {
      refresh: () => ({
        models,
        confirmed: { Muse: true },
        errors: { Claude: { code: "install" }, Codex: { code: "install" }, Gemini: { code: "install" } },
      }),
    },
  });
  assert.equal(h.w.modelStatus(), "");
  await h.send("موعد A-12 الساعة 09:30");
  await h.send("هل تذكر الموعد؟");
  assert.equal(h.live.length, 2);
  for (const m of h.live) {
    assert.equal(m.provider, "Muse");
    assert.equal(m.modelId, muse.id);
    assert.equal(m.effort, "");
    assert.equal(m.web, undefined);
    assert.equal(m.key, undefined);
    assert.match(m.body, /موعد A-12/);
  }
  assert.match(h.live[1].body, /رد من 6/);
  assert.match(h.live[1].body, /هل تذكر الموعد/);
});
