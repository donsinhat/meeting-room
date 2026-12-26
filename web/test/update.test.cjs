const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { fixture } = require("./fixture.cjs");
const rooms = [{ name: "اجتماع", members: [1], msgs: [] }];
const found = {
  stage: "found",
  latest: "9.9.0",
  notes: "<!-- ar -->\n- إصلاح مهم\n<!-- en -->\n- An important fix <img src=x onerror=alert(1)>",
};
// Plays the program's side: every action answers with the next state of the list.
const script = (steps, seen = []) => ({
  seen,
  update: (msg) => {
    seen.push(msg.action);
    const next = steps[msg.action];
    if (next === undefined) throw Error("unexpected " + msg.action);
    const value = Array.isArray(next) ? (next.length > 1 ? next.shift() : next[0]) : next;
    return { done: 0, problem: "", result: null, ...value };
  },
});

test("A new version is offered with its own notes, and only a click installs it", async (t) => {
  const s = script({
    check: found,
    install: { ...found, stage: "downloading", done: 40 },
    status: [
      { ...found, stage: "testing" },
      { ...found, problem: "damaged" },
    ],
  });
  const h = await fixture(t, { rooms, handlers: { update: s.update } });
  assert.deepEqual(s.seen, [], "a browser tab never asks by itself");
  h.w.settings(7);
  assert.match(h.q("#updatePanel").textContent, /إصدار البرنامج\s*9\.8\.7/);
  assert.equal(h.q(".settingsLink.news"), null);
  await h.w.checkUpdate();
  assert.match(h.q("#updatePanel b").textContent, /فيه نسخة جديدة\s*9\.9\.0/);
  assert.equal(h.q("#updatePanel b bdi").dir, "ltr");
  assert.equal(h.q("#updateNotes").textContent.trim(), "إصلاح مهم");
  assert.ok(h.q("#left .settingsLink.news .newsDot"));
  assert.ok(h.q("dialog nav .news"));
  assert.deepEqual(s.seen, ["check"]);
  await h.w.installUpdate();
  assert.equal(h.q("#updatePanel progress").value, 40);
  await delay(1300);
  assert.match(h.q("#updateState").textContent, /ما طابق الأصل/);
  assert.match(h.q("#updatePanel button").textContent, /حدّث الآن/);
  assert.ok(!s.seen.includes("restart"));
});

test("Notes in English show the English part without running anything in it", async (t) => {
  const s = script({ check: found });
  const h = await fixture(t, { rooms, prefs: { lang: 1 }, handlers: { update: s.update } });
  h.w.settings(7);
  await h.w.checkUpdate();
  assert.match(h.q("#updateNotes").textContent, /An important fix/);
  assert.equal(h.q("#updateNotes img"), null);
  assert.doesNotMatch(h.q("#updateNotes").textContent, /إصلاح/);
});

test("An unsent draft keeps the restart in the user's hands", async (t) => {
  const s = script({
    check: found,
    install: { ...found, stage: "ready" },
    status: { ...found, stage: "ready" },
  });
  const h = await fixture(t, { rooms, handlers: { update: s.update } });
  h.fill("#message", "مسودة ما انرسلت");
  h.w.settings(7);
  await h.w.checkUpdate();
  await h.w.installUpdate();
  assert.match(h.q("#updatePanel button").textContent, /أعد التشغيل الآن/);
  assert.ok(!s.seen.includes("restart"));
});

test("Problems are explained and a quiet look stays quiet", async (t) => {
  const s = script({ check: { stage: "", problem: "offline" } });
  const h = await fixture(t, { rooms, handlers: { update: s.update } });
  h.w.settings(7);
  await h.w.checkUpdate(true);
  assert.equal(h.q("#updateState").textContent, "");
  await h.w.checkUpdate();
  assert.match(h.q("#updateState").textContent, /GitHub/);
});

test("A restart that the program holds back leaves the button and says why", async (t) => {
  const s = script({
    check: found,
    install: { ...found, stage: "ready" },
    status: { ...found, stage: "ready" },
    restart: { held: "saving" },
  });
  const h = await fixture(t, { rooms, handlers: { update: s.update } });
  h.w.settings(7);
  await h.w.checkUpdate();
  await h.w.installUpdate();
  await delay(60);
  assert.ok(s.seen.includes("restart"), "it tries by itself when nothing is open in the page");
  assert.match(h.q("#updatePanel button").textContent, /أعد التشغيل الآن/);
  await h.w.restartForUpdate();
  assert.match(h.q("#toast").textContent, /نافذة الحفظ/);
});

test("A problem leads to the releases page through the usual question", async (t) => {
  const page = "https://github.com/someone/meeting-room/releases";
  const s = script({ check: { stage: "", problem: "offline", page } });
  const h = await fixture(t, { rooms, handlers: { update: s.update } });
  h.w.settings(7);
  await h.w.checkUpdate();
  assert.equal(h.q("#updateState a").getAttribute("href"), page);
});

for (const [name, opts] of [
  ["a phone", { phone: { name: "جوال" } }],
  ["a visiting participant", { isolated: true }],
])
  test(`Updates are not offered to ${name}`, async (t) => {
    const s = script({});
    const h = await fixture(t, { rooms, ...opts, handlers: { update: s.update } });
    h.w.settings(7);
    assert.equal(h.q("#updatePanel"), null);
    assert.match(h.q("#appVersion").textContent, /9\.8\.7/);
    await h.w.checkUpdate();
    assert.deepEqual(s.seen, []);
  });
