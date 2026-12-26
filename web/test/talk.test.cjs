const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { fixture, inventory } = require("./fixture.cjs");
const discussion = (talk, rest = {}) => ({
  rooms: [{ name: "نقاش", members: [1, 2, 4], log: [], mode: 0, review: true, talk, ...rest }],
});
const talkOf = (h) => h.live.filter((v) => v.body.includes("open discussion")).map((v) => v.i);
const wait = async (h, done) => {
  for (let n = 0; n < 200 && !done(); n++) await h.settle();
  assert.ok(done(), "did not finish");
};
const over = (h) => () => h.q("#busy").hidden;

test("Names come from the tools, and a reply keeps the name of the model that wrote it", async (t) => {
  let models = inventory();
  const h = await fixture(t, { handlers: { refresh: () => ({ models, confirmed: { Claude: true } }) } });
  assert.deepEqual(
    h.all("#right .member-name").map((e) => e.textContent),
    ["Opus 5.6 · Claude Code", "GPT-6.3-Astra", "Gemini 4 Neon"],
  );
  await h.send("سؤال");
  models = inventory().map((m) => (m.id === "opus" ? { ...m, name: "Opus 7" } : m));
  await h.w.refresh();
  await h.settle();
  assert.match(h.q("#right .member-name").textContent, /^Opus 7/);
  assert.match(h.q("article.agent").textContent, /Opus 5\.6/);
  await h.send("سؤال ثاني");
  assert.match(h.live.at(-1).body, /\[Opus 5\.6 · Claude Code\]/);
  assert.match(h.all("article.agent").at(-3).textContent, /Opus 7/);
});
test("Short names still reach one participant, and an unclear one reaches nobody", async (t) => {
  const h = await fixture(t, { rooms: [{ name: "أ", members: [1, 2, 4], log: [] }] });
  for (const [text, i] of [
    ["@Astra سؤال", 2],
    ["@Gemini Neon سؤال", 4],
    ["@Neon، سؤال", 4],
    ["@opus سؤال", 1],
    ["@Opus · Claude Code سؤال", 1],
    ["@GPT-6.3-Astra سؤال", 2],
  ]) {
    const before = h.live.length;
    await h.send(text);
    assert.equal(h.live.length, before + 1, text);
    assert.equal(h.live.at(-1).i, i, text);
  }
  h.fill("#message", "@Astra");
  assert.ok(h.q("#send").disabled);
  const both = await fixture(t, { rooms: [{ name: "أ", members: [1, 5], log: [] }] });
  await both.send("@Opus سؤال");
  assert.equal(both.live.length, 0);
  assert.match(both.q("#actionError").textContent, /قائمة @/);
});
test("A cloud while thinking, a check after a reply, a mark after a failure and nothing before a question", async (t) => {
  const held = new Map();
  const h = await fixture(t, { handlers: { live: (v, s) => void held.set(v.i, s) } });
  const states = () => h.all("#right [data-state]").map((e) => e.dataset.is || "");
  assert.deepEqual(states(), ["", "", ""]);
  assert.ok(h.all("#right [data-state]").every((e) => e.hidden));
  await h.send("سؤال");
  assert.deepEqual(states(), ["thinks", "thinks", "thinks"]);
  const cloud = h.q('#right [data-state="1"] .thought');
  held.get(2).push({ text: "رد" });
  await h.settle();
  assert.deepEqual(states(), ["thinks", "done", "thinks"]);
  assert.equal(h.q('#right [data-state="1"] .thought'), cloud, "the moving cloud was drawn again");
  assert.equal(h.q('#right [data-state="2"]').title, "رد");
  held.get(4).push({ code: "quota", error: "حد" });
  held.get(1).push({ text: "رد" });
  await wait(h, over(h));
  assert.deepEqual(states(), ["done", "done", "failed"]);
  await h.send("@Astra لك وحدك");
  assert.deepEqual(states(), ["", "thinks", ""]);
});
test("An open discussion goes in turn, asks only those with something new to hear, and ends with an outcome", async (t) => {
  const lines = { 1: ["أ1", "أ2"], 2: ["ب1"], 4: [] };
  const h = await fixture(t, {
    ...discussion(0),
    handlers: {
      live: (v) =>
        v.body.includes("The discussion has ended")
          ? { text: "النتيجة النهائية" }
          : v.body.includes("open discussion")
            ? { text: lines[v.i].shift() || "[PASS]" }
            : { text: "رأي " + v.i },
    },
  });
  assert.match(h.q("#foot").textContent, /بدون حد/);
  await h.send("ناقشوا");
  await wait(h, over(h));
  // Round 1: all three. Round 2: all have news. Round 3: only the two who have not heard أ2.
  assert.deepEqual(talkOf(h), [1, 2, 4, 1, 2, 4]);
  const second = h.live.filter((v) => v.body.includes("open discussion"))[1];
  assert.match(second.body, /أ1/, "the second speaker heard the first");
  assert.ok(h.live.slice(3).every((v) => v.mode === "review"));
  const log = h.data.rooms[0].log;
  assert.equal(log.at(-1).mode, "outcome");
  assert.equal(log.at(-1).text, "النتيجة النهائية");
  assert.equal(h.all("article.outcome").length, 1);
  assert.doesNotMatch(h.q("#thread").textContent, /PASS/);
  assert.match(h.q("#thread").textContent, /ما عنده إضافة/);
});
test("A chosen number of rounds is the most they speak, and the cost is shown before sending", async (t) => {
  let n = 0;
  const h = await fixture(t, { ...discussion(2), handlers: { live: () => ({ text: "كلام " + ++n }) } });
  assert.match(h.q("#foot").textContent, /جولتين نقاش · 10 طلبات بالكثير/);
  await h.send("ناقشوا");
  await wait(h, over(h));
  assert.equal(h.live.length, 10);
  assert.equal(h.data.rooms[0].log.at(-1).mode, "outcome");
});
test("Asking for the outcome lets the speaker finish, and stop ends everything", async (t) => {
  const held = [];
  let hold = false;
  const h = await fixture(t, {
    ...discussion(0),
    handlers: {
      // An open discussion has no end of its own here, so every answer takes a moment.
      live: async (v, s) => {
        await tick();
        if (hold && !v.body.includes("has ended")) return void held.push(s);
        return { text: "كلام " + h.live.length };
      },
    },
  });
  h.fill("#message", "ناقشوا");
  h.click("#send");
  await wait(h, () => talkOf(h).length >= 4);
  hold = true;
  await wait(h, () => held.length === 1);
  h.click(h.btn("#busy", "عطوني الخلاصة"));
  assert.ok(h.btn("#busy", "عطوني الخلاصة").disabled);
  const asked = h.live.length;
  held.pop().push({ text: "آخر كلمة" });
  await wait(h, over(h));
  assert.equal(h.live.length, asked + 1);
  assert.equal(h.data.rooms[0].log.at(-1).mode, "outcome");
  assert.match(h.live.at(-1).body, /آخر كلمة/);
  h.fill("#message", "مرة ثانية");
  h.click("#send");
  await wait(h, () => held.length === 3);
  h.click(h.btn("#busy", "إيقاف"));
  await h.settle();
  assert.ok(h.q("#busy").hidden);
  const after = h.live.length;
  for (const s of held) s.push({ text: "متأخر" });
  await h.settle();
  assert.equal(h.live.length, after);
});
test("A participant that fails leaves the discussion, and a lost connection to the history ends it", async (t) => {
  let turns = 0;
  const h = await fixture(t, {
    ...discussion(3),
    handlers: {
      live: (v) =>
        v.i === 2 && v.body.includes("open discussion")
          ? { code: "quota", error: "حساب المزوّد وصل حد الاستخدام." }
          : { text: "كلام " + ++turns },
    },
  });
  await h.send("ناقشوا");
  await wait(h, over(h));
  assert.equal(talkOf(h).filter((i) => i === 2).length, 1);
  assert.deepEqual(
    talkOf(h).filter((i) => i !== 2),
    [1, 4, 1, 4, 1, 4],
  );
  let saves = 0;
  const lost = await fixture(t, {
    ...discussion(0),
    handlers: {
      live: () => ({ text: "كلام " + ++turns }),
      save: (msg, s, data) =>
        ++saves > 3
          ? { code: "save", error: "تعذّر الحفظ" }
          : ((data.rooms = msg.rooms), { rev: ++data.rev }),
    },
  });
  await lost.send("ناقشوا");
  await wait(lost, over(lost));
  const count = lost.live.length;
  await lost.settle();
  assert.equal(lost.live.length, count);
  assert.ok(count < 10, "went on without saving");
});
test("The length is chosen with the mode, kept with the meeting, and older meetings keep one review", async (t) => {
  const h = await fixture(t, {
    rooms: [{ name: "أ", members: [1, 2, 4], log: [], mode: 0, review: true }],
  });
  assert.match(h.q("#foot").textContent, /مراجعة وحدة · 6 طلبات بالكثير/);
  h.click(".modeTrigger");
  const slider = h.q("dialog input[type=range]");
  assert.equal(slider.value, "1");
  h.fill(slider, "11");
  assert.match(h.q("#talkName").textContent, /براحتهم/);
  assert.match(h.q("#talkHint").textContent, /بدون حد/);
  h.fill(slider, "11", "change");
  await h.settle();
  assert.equal(h.data.rooms[0].talk, 0);
  h.click(h.btn("dialog", "تم"));
  assert.match(h.q("#foot").textContent, /بدون حد/);
  h.click(".modeTrigger");
  h.click("[data-mode='0']");
  assert.equal(h.q("dialog").open, false);
  assert.match(h.q("#foot").textContent, /عدد الطلبات 3/);
  h.click(".modeTrigger");
  assert.equal(h.q("dialog input[type=range]"), null);
  h.click("[data-mode='3']");
  assert.equal(h.q("dialog input[type=range]").value, "11");
  await h.settle();
});
test("A name with its version stays in order inside Arabic text, and does not turn the sentence around", async (t) => {
  const h = await fixture(t);
  const at = (html) => {
    const e = h.w.document.createElement("div");
    e.innerHTML = html;
    return e;
  };
  const together = (text, name) =>
    [...at(h.w.rich(text)).querySelectorAll("bdi[dir=ltr]")].some((b) => b.textContent === name);
  assert.ok(together("الثلاثة (Opus 5.6 و GPT-6.3-Astra) متفقون", "Opus 5.6"));
  assert.ok(together("ردًا على **Claude Opus 5.6**: صحيح", "Claude Opus 5.6"));
  assert.ok(together("السعر في Pro 125.50 SAR شهريًا", "125.50 SAR"));
  assert.ok(together("النسبة في Pro 12.5% أقل", "12.5%"));
  assert.ok(
    [...at(h.w.userMarkup("يا @Opus 5.6 وش رأيك")).querySelectorAll("bdi")].some(
      (b) => b.textContent === "@Opus 5.6",
    ),
  );
  const list = at(
    h.w.rich("- Opus 5.6 و Gemini 4 Neon يفضّلان التثبيت للمستخدم الحالي فقط\n- Use the installer"),
  );
  assert.deepEqual(
    [...list.querySelectorAll("li > bdi")].map((b) => b.dir),
    ["rtl", "auto"],
  );
  const lines = at(h.w.rich("Opus 5.6 يوافق على هذا الرأي كله\nand this line is English"));
  assert.deepEqual(
    [...lines.querySelectorAll(".replyLine")].map((b) => b.dir),
    ["rtl", "auto"],
  );
});
