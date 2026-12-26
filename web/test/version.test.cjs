const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");
const rooms = [{ name: "اجتماع", members: [1], msgs: [] }];
for (const [lang, label] of [
  [0, "إصدار البرنامج"],
  [1, "App version"],
]) {
  test(`Data settings show the version reported by the host (${label})`, async (t) => {
    const h = await fixture(t, { rooms, version: "3.20.1", prefs: { lang } });
    h.w.settings(7);
    assert.equal(h.q("#appVersion").textContent.trim(), `${label} 3.20.1`);
    assert.equal(h.q("#appVersion bdi").dir, "ltr");
  });
}
test("The version line is omitted when the host reports none", async (t) => {
  const load = (_msg, _ws, { version, ...rest }) => rest;
  const h = await fixture(t, { rooms, handlers: { load } });
  h.w.settings(7);
  assert.ok(h.q("#dialogTitle"));
  assert.equal(h.q("#appVersion"), null);
});
