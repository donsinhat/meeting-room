const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");
const room = (id, name, log = []) => ({ id, name, members: [1], log });
const phone = { home: "http://127.0.0.1:18795", preferences: null };
// Another device saved `rooms`, or started or ended a round.
async function elsewhere(h, { rooms, busy = false }) {
  if (rooms) {
    h.data.rooms = rooms;
    h.data.rev++;
  }
  for (const w of h.watchers) w.push({ rev: h.data.rev, busy });
  await h.settle();
  await h.settle();
}
test("Changes from the other device appear without touching what is being typed here", async (t) => {
  const h = await fixture(t, { rooms: [room("a", "الأول"), room("b", "الثاني")] });
  h.w.go(1);
  await h.settle();
  h.fill("#message", "مسودة");
  h.q("#message").setSelectionRange(2, 4);
  await elsewhere(h, {
    rooms: [
      room("new", "جديد"),
      room("a", "الأول"),
      room("b", "الثاني", [{ user: "من الجوال", time: "10:00" }]),
    ],
  });
  assert.equal(h.q("main h1").textContent, "الثاني");
  assert.match(h.q("#thread").textContent, /من الجوال/);
  assert.equal(h.q("#message").value, "مسودة");
  assert.equal(h.q("#message").selectionStart, 2);
  // The next save continues from the new version instead of conflicting with it.
  h.fill("#message", "");
  await h.send("تابع");
  assert.equal(h.q("#notice").hidden, true);
  assert.equal(h.data.rooms[2].log.length, 3);
});
test("A draft survives when its meeting was deleted on the other device", async (t) => {
  const h = await fixture(t, { rooms: [room("a", "الأول"), room("b", "الثاني")] });
  h.w.go(1);
  await h.settle();
  h.fill("#message", "لا تضيّعني");
  await elsewhere(h, { rooms: [room("a", "الأول")] });
  assert.equal(h.q("main h1").textContent, "الأول");
  assert.equal(h.q("#message").value, "لا تضيّعني");
});
test("An open dialog is never pulled away, the change waits for it to close", async (t) => {
  const h = await fixture(t, { rooms: [room("a", "الأول")] });
  h.w.settings(0);
  await elsewhere(h, { rooms: [room("a", "اسم جديد")] });
  assert.ok(h.q("dialog").open);
  assert.equal(h.q("main h1").textContent, "الأول");
  h.q("dialog").close();
  await h.settle();
  await h.settle();
  assert.equal(h.q("main h1").textContent, "اسم جديد");
});
test("A round on the other device pauses sending here, then its replies arrive", async (t) => {
  const h = await fixture(t, { rooms: [room("a", "الأول")] });
  h.fill("#message", "سؤال");
  await elsewhere(h, { busy: true });
  assert.ok(h.q("#send").disabled && !h.q("#busy").hidden);
  assert.match(h.q("#busy").textContent, /جهاز ثاني/);
  h.w.send();
  await h.settle();
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#message").value, "سؤال");
  await elsewhere(h, { rooms: [room("a", "الأول", [{ agent: 1, text: "وصل الرد", time: "10:01" }])] });
  assert.match(h.q("#thread").textContent, /وصل الرد/);
  assert.ok(!h.q("#send").disabled && h.q("#busy").hidden);
});
test("What both devices changed is merged field by field, and replies keep pointing at their question", async (t) => {
  const log = [
    { user: "الأول", time: "9:00", id: "u1" },
    { agent: 1, text: "رد", source: 0, contextEnd: 1 },
  ];
  const h = await fixture(t, {
    rooms: [
      { ...room("a", "أ", log), members: [1, 2], roles: { 1: "ناقد" }, efforts: {}, context: "REF" },
      room("b", "ب"),
      room("gone", "محذوف"),
    ],
  });
  const read = (code) => h.w.eval(code);
  // The computer saves while this device is cut off with changes of its own.
  h.data.rooms = structuredClone(h.data.rooms).filter((v) => v.id !== "gone");
  Object.assign(h.data.rooms[0], {
    name: "اسم من الكمبيوتر",
    members: [1, 2, 4],
    roles: { 1: "ناقد", 2: "محلل" },
    context: "REF+PC",
    log: [
      ...log,
      { user: "من الكمبيوتر", id: "u2" },
      { agent: 2, text: "رد الكمبيوتر", source: 2, contextEnd: 3 },
    ],
  });
  h.data.rooms.unshift(room("pc", "جديد من الكمبيوتر"));
  h.data.rev++;
  read(`Object.assign(rooms[0], { group: "مجموعة", members: [2], context: "REF+PHONE" }); rooms[0].roles[1] = "مراجع";
    rooms[0].log.push({ user: "من الجوال", id: "u3" }, { agent: 1, text: "رد الجوال", source: 2, contextEnd: 3 });
    rooms.unshift(blank("جديد من الجوال", [1])); index = 1; draw(); persist()`);
  await h.settle();
  await h.settle();
  assert.equal(h.q("#notice").hidden, true);
  assert.equal(h.q("main h1").textContent, "اسم من الكمبيوتر");
  const saved = h.data.rooms;
  assert.deepEqual(
    saved.map((v) => v.name),
    ["جديد من الجوال", "جديد من الكمبيوتر", "اسم من الكمبيوتر", "ب"],
  );
  const both = saved[2];
  assert.equal(both.group, "مجموعة");
  assert.deepEqual(both.members, [2, 4]);
  assert.deepEqual(both.roles, { 1: "مراجع", 2: "محلل" });
  assert.equal(both.context, "REF+PC+PHONE");
  assert.deepEqual(
    both.log.map((v) => v.user || v.text),
    ["الأول", "رد", "من الكمبيوتر", "رد الكمبيوتر", "من الجوال", "رد الجوال"],
  );
  assert.deepEqual([both.log[5].source, both.log[5].contextEnd], [4, 5]);
  assert.equal(both.log[both.log[5].source].user, "من الجوال");
});
test("A form saved after the other device moved on changes the meeting it was opened for", async (t) => {
  const h = await fixture(t, { rooms: [room("a", "أ"), room("b", "ب", [{ user: "س" }])] });
  h.w.roomMenu(1);
  h.fill("#titleBox", "ب جديد");
  await elsewhere(h, {
    rooms: [room("new", "ج"), room("a", "أ"), room("b", "ب", [{ user: "س" }, { user: "أطول" }])],
  });
  h.click(h.btn("dialog", "حفظ"));
  await h.settle();
  await h.settle();
  assert.equal(h.q("#notice").hidden, true);
  assert.deepEqual(
    h.data.rooms.map((v) => [v.id, v.name, v.log.length]),
    [
      ["new", "ج", 0],
      ["a", "أ", 0],
      ["b", "ب جديد", 2],
    ],
  );
});
test("A failed refresh is repeated and sending waits for it", async (t) => {
  let fail = 0;
  const h = await fixture(t, {
    rooms: [room("a", "أ")],
    handlers: {
      load: (m, s, d) => {
        if (fail-- > 0) return void s.close();
        return d;
      },
    },
  });
  h.fill("#message", "سؤال");
  fail = 1;
  await elsewhere(h, { rooms: [room("a", "أ", [{ user: "أحدث" }])] });
  assert.ok(h.q("#send").disabled, "still behind");
  await new Promise((r) => setTimeout(r, 650));
  await h.settle();
  assert.match(h.q("#thread").textContent, /أحدث/);
  assert.ok(!h.q("#send").disabled);
  assert.equal(h.q("#message").value, "سؤال");
});
test("On the phone the computer-only steps are explained instead of offered", async (t) => {
  const linked = { ...room("a", "الأول"), project: { path: "C:\\Work\\Game", edit: true }, audit: [] };
  const h = await fixture(t, { phone, rooms: [linked], prefs: { voice: 3 } });
  h.w.projectDialog();
  assert.ok(!h.q("#path") && !h.q("#browse"));
  assert.match(h.q("dialog").textContent, /Game/);
  assert.doesNotMatch(h.q("dialog").textContent, /C:\\/);
  h.click(h.btn("dialog", "فصل المشروع"));
  await h.settle();
  assert.ok(!h.data.rooms[0].project);
  h.w.settings(5);
  assert.equal(h.q("#voiceKey"), null);
  h.w.settings(8);
  assert.match(h.q("dialog").textContent, /هذا الجوال مربوط/);
  assert.equal(h.q("#phoneAccess"), null);
  assert.ok(!h.events.some((e) => e.op === "remote" || e.op === "voiceKey"));
});
test("A link to this app sent from the phone becomes the address the participants can open", async (t) => {
  const h = await fixture(t, {
    phone,
    rooms: [room("a", "الأول")],
    handlers: { live: () => ({ text: "فتحت", actions: ["open"] }) },
  });
  for (const link of ["http://fixture.invalid/", "http://127.0.0.1:18795/"]) await h.send("جرّب " + link);
  assert.deepEqual(
    h.live.map((v) => v.browser.target),
    [phone.home, phone.home],
  );
});
test("The Phone section follows access, pairing and devices, in both languages", async (t) => {
  for (const [lang, start, pair, paired] of [
    [0, "الدخول من الجوال", "ربط جوال", "متصل الآن"],
    [1, "Phone access", "Pair a phone", "Connected now"],
  ]) {
    const state = { on: false, state: "off", url: "", problem: "", help: "", devices: [] };
    const h = await fixture(t, {
      prefs: { lang },
      rooms: [room("a", "A")],
      handlers: {
        remote: (m) => {
          if (m.action === "on")
            Object.assign(state, { on: true, state: "on", url: "https://pc.example.ts.net" });
          if (m.action === "pair")
            return {
              url: "https://pc.example.ts.net/#pair=0",
              size: 21,
              path: "M0 0h1v1h-1z",
              seconds: 300,
            };
          return structuredClone(state);
        },
      },
    });
    h.w.settings(8);
    await h.settle();
    assert.match(h.q("#phoneAccess").textContent, new RegExp(start));
    h.click("#phoneAccess button:has(.switch)");
    await h.settle();
    assert.match(h.q("#phoneAccess").textContent, /pc\.example\.ts\.net/);
    h.click(h.btn("#phoneAccess", pair));
    await h.settle();
    assert.equal(h.q("svg.qr").getAttribute("viewBox"), "-4 -4 29 29");
    state.devices.push({ id: "d1", name: 'Android <b>"x"', seen: Date.now() / 1000, online: true });
    await h.w.phoneStatus();
    assert.equal(h.q("svg.qr"), null);
    assert.match(h.q("#phoneAccess").textContent, new RegExp(paired));
    assert.equal(h.q("#phoneAccess b"), null, "a device name is text");
    h.q("dialog").close();
  }
});
test("Isolated visits never follow the owner's meetings or see phone access", async (t) => {
  const h = await fixture(t, { isolated: true, rooms: [room("a", "A")] });
  assert.equal(h.watchers.size, 0);
  h.w.settings(8);
  assert.equal(h.q("#phoneAccess"), null);
});
