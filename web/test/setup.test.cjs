const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
const none = {
  models: inventory().map((m) => ({ ...m, active: false })),
  confirmed: { Claude: false, Codex: false, Gemini: false },
  errors: Object.fromEntries(
    ["Claude", "Codex", "Gemini"].map((k) => [
      k,
      { code: "install", error: "غير مثبّتة على هذا الكمبيوتر." },
    ]),
  ),
  host: { node: false, dictation: false },
};
test("A new computer is told what is missing, in both languages, and recovers after a refresh", async (t) => {
  for (const [lang, title, missing] of [
    [0, /نجهّز المشاركين/, "ناقصة"],
    [1, /Set up the participants/, "Missing"],
  ]) {
    let found = none;
    const h = await fixture(t, {
      prefs: { lang },
      host: none.host,
      models: none.models,
      handlers: { refresh: () => found },
    });
    assert.match(h.q("#thread").textContent, title);
    h.click("#thread .empty button");
    await h.settle();
    const rows = h.all("dialog .err").map((e) => e.textContent.trim());
    assert.deepEqual(rows, [missing, missing, missing, missing]);
    assert.match(h.q("dialog").textContent, /Node\.js/);
    found = {
      models: inventory(),
      confirmed: { Claude: true, Codex: true, Gemini: true },
      host: { node: true, dictation: true },
    };
    h.click(h.all("dialog button").find((b) => b.getAttribute("onclick") === "refresh()"));
    await h.settle();
    assert.equal(h.all("dialog .err").length, 0);
    assert.doesNotMatch(h.q("dialog").textContent, /Node\.js/);
    h.q("dialog").close();
    assert.doesNotMatch(h.q("#thread").textContent, title);
  }
});
test("Missing local dictation is explained before the microphone is requested", async (t) => {
  const h = await fixture(t, {
    host: { node: true, dictation: false },
    rooms: [{ name: "أ", members: [1], log: [] }],
  });
  h.click("#mic");
  assert.match(h.q("dialog").textContent, /Whisper غير مركّب/);
  assert.ok(!h.events.some((e) => e.op === "dictate"));
});
