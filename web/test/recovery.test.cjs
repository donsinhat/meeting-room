const test = require("node:test"),
  assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
test("Refreshing mid-round keeps finished answers and lets the user retry only unfinished work", async (t) => {
  const h = await fixture(t, {
    handlers: { live: (v) => (v.i === 4 ? undefined : { text: "أنجز " + v.i }) },
  });
  await h.send("سجل ذلك");
  assert.equal(h.data.rooms[0].log.filter((a) => a.pending).length, 1);
  const b = await fixture(t, { rooms: h.data.rooms });
  assert.equal(b.all(".agent .err").length, 1);
  assert.match(b.q("#thread").textContent, /أنجز 2/);
  b.click(b.btn("#thread", "إعادة المحاولة"));
  await b.settle();
  assert.deepEqual(
    b.live.map((m) => m.i),
    [4],
  );
  assert.equal(b.all(".agent .err").length, 0);
  h.click(h.btn("#busy", "إيقاف"));
  await h.settle();
});
test("A lost save acknowledgement recovers only when the persisted attempt matches exactly", async (t) => {
  let drop = true;
  const h = await fixture(t, {
    handlers: {
      save: (m, s, d) => {
        assert.equal(m.rev, d.rev);
        d.rooms = m.rooms;
        ++d.rev;
        if (drop) {
          drop = false;
          s.close();
          return;
        }
        return { rev: d.rev };
      },
    },
  });
  await h.send("اختبار الحفظ");
  assert.equal(h.live.length, 0);
  h.click(h.btn("#notice", "استعادة الاتصال"));
  await h.settle();
  assert.ok(h.q("#notice").hidden);
  assert.equal(h.q("#message").value, "اختبار الحفظ");
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 3);
  assert.equal(h.data.rooms[0].log.filter((v) => v.user).length, 1);
});
test("After a lost save, what another device wrote is merged and never overwritten", async (t) => {
  const h = await fixture(t, {
    handlers: {
      save: (m, s, d) => {
        d.rooms = [{ name: "اجتماع آخر", members: [] }];
        d.rev++;
        s.close();
      },
    },
  });
  await h.send("مختلف");
  h.click(h.btn("#notice", "استعادة الاتصال"));
  await h.settle();
  const saves = h.events.filter((v) => v.op === "save");
  assert.equal(saves.length, 2);
  assert.ok(saves[1].rooms.some((room) => room.name === "اجتماع آخر"));
  assert.equal(saves[1].rooms.length, 2);
  // This second save is lost as well, so the page keeps saying so and keeps the text.
  assert.equal(h.q("#notice").hidden, false);
  assert.equal(h.q("#message").value, "مختلف");
});
test("A long meeting renders incrementally, keeps message IDs and caps prompt context", async (t) => {
  const log = Array.from({ length: 1810 }, (_, i) =>
    i % 2
      ? { agent: 2, text: "**فكرة** رقم " + i + " ".repeat(70) }
      : { user: "رسالة رقم " + i + "أ".repeat(110) },
  );
  const h = await fixture(t, { rooms: [{ name: "محادثة طويلة", log, members: [2] }] });
  assert.equal(h.all(".mine,.agent").length, 60);
  assert.ok(h.q("#entry1809"));
  assert.ok(!h.q("#message0"));
  h.click(".day button");
  assert.equal(h.all(".mine,.agent").length, 120);
  await h.send("آخر سؤال");
  assert.equal(h.data.rooms[0].log.length, 1812);
  assert.ok(h.live[0].body.length < 46000);
  assert.match(h.live[0].body, /آخر سؤال/);
  assert.doesNotMatch(h.live[0].body, /رسالة رقم 0أ/);
});
test("A second room gets a new session and cannot inherit folders or references", async (t) => {
  const h = await fixture(t, {
    rooms: [
      {
        name: "أ",
        members: [2],
        context: "REF-ONLY-1",
        project: { path: "C:\\Fixture", edit: false },
        log: [],
      },
    ],
  });
  await h.send("غرفة أ");
  h.click(h.btn("#left", "اجتماع جديد"));
  h.fill("#titleBox", "ب");
  h.click(h.btn("dialog", "إنشاء"));
  await h.send("أمر جديد");
  assert.match(h.live[0].body, /REF-ONLY-1/);
  assert.doesNotMatch(h.live[1].body, /REF-ONLY-1|غرفة أ/);
  assert.equal(h.live[1].project, undefined);
});
test("Proposal generation is independent of minutes and is recoverable after a provider failure", async (t) => {
  let bad = false;
  const h = await fixture(t, {
    handlers: {
      live: (v) =>
        v.mode !== "proposal"
          ? { text: "مداخلة" }
          : bad
            ? { error: "لم يصل رد", code: "empty" }
            : { text: "**مقترح قابل للاختبار**" },
    },
  });
  await h.send("الموضوع");
  h.click("#right .tabs button:nth-child(2)");
  h.click(h.btn("#right", "المقترح"));
  h.fill("#proposalWriter", "2", "change");
  h.click(h.btn("dialog", "كتابة المقترح"));
  await h.settle();
  assert.equal(h.live.at(-1).mode, "proposal");
  assert.equal(h.live.at(-1).i, 4);
  assert.ok(h.q("dialog").open);
  assert.match(h.q("dialog").textContent, /مقترح قابل للاختبار/);
  h.click(h.btn("dialog", "Markdown"));
  assert.match(h.downloads.at(-1).name, /^مقترح - اجتماع بلا عنوان - \d{4}-\d\d-\d\d\.md$/);
  bad = true;
  h.click(h.btn("dialog", "تحديث المقترح"));
  await h.settle();
  assert.match(h.q("dialog").textContent, /لم يصل رد/);
  assert.match(h.q("dialog").textContent, /مقترح قابل للاختبار/);
  assert.equal(h.data.rooms[0].summary, undefined);
});
test("A disconnected model reports a failure independently and does not strand the round", async (t) => {
  const h = await fixture(t, {
    handlers: {
      live: (v, s) => {
        if (v.i === 1) {
          s.close();
          return;
        }
        return { text: "مكتمل" };
      },
    },
  });
  await h.send("مهم");
  assert.equal(h.all(".agent .err").length, 1);
  assert.match(h.q(".err").textContent, /انقطع الاتصال/);
  assert.ok(h.q("#busy").hidden);
  assert.equal(h.data.rooms[0].log.filter((a) => a.text === "مكتمل").length, 2);
});
test("A cached provider list is labelled as stale on refresh failure; missing model is not called", async (t) => {
  const models = inventory();
  models[4].active = false;
  const h = await fixture(t, {
    rooms: [{ name: "غرفة", members: [2, 4] }],
    models,
    handlers: { refresh: () => ({ models, errors: { Gemini: { code: "auth", error: "سجّل دخولك" } } }) },
  });
  assert.match(h.q("#foot").textContent, /Antigravity/);
  await h.send("من متاح؟");
  assert.deepEqual(
    h.live.map((m) => m.i),
    [2],
  );
  assert.match(h.q("#thread .err").textContent, /غير متاح/);
  h.click(h.btn("#left", "الإعدادات"));
  h.click(h.btn("nav", "الحسابات"));
  assert.match(h.q("section").textContent, /سجّل دخولك/);
});
test("While offline, missing microphone support reports the issue without clearing the draft or sending it", async (t) => {
  const h = await fixture(t);
  h.fill("#message", "ما زالت مسودة");
  h.click("#mic");
  await h.settle();
  assert.match(h.q("#actionError").textContent, /الميكروفون/);
  assert.equal(h.q("#message").value, "ما زالت مسودة");
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#message").readOnly, false);
});

test("A partial response is clearly separated and excluded from future prompts; tool fragments stay hidden", async (t) => {
  const h = await fixture(t, {
    handlers: {
      live: (v, s) => {
        if (v.i === 4) return { text: "المشارك الثالث أكمل رده." };
        s.push({
          delta:
            v.i === 1
              ? "اكتمال جملة طويلة قبل الانقطاع. كلمة ناقصة"
              : '{"mr":"read","path":"test.txt"}. كلام خاطئ',
        });
        return { code: "network", error: "انقطع الاتصال." };
      },
    },
  });
  await h.send("ماذا حدث؟");
  assert.equal(h.all(".partial").length, 1);
  assert.match(h.q(".partial p").textContent, /اكتمال جملة طويلة قبل الانقطاع\./);
  assert.doesNotMatch(h.q("#thread").textContent, /كلمة ناقصة|test\.txt|"mr"/);
  await h.send("@Gemini Neon متابعة");
  assert.doesNotMatch(h.live.at(-1).body, /كلمة ناقصة|اكتمال جملة طويلة|test\.txt/);
});
test("Bad browser preferences fall back to safe defaults and selection is accessible", async (t) => {
  const h = await fixture(t, {
    prefs: { lang: 22, theme: 51, accent: 77, name: null, size: "x", font: 999 },
  });
  assert.equal(h.doc.documentElement.dir, "rtl");
  assert.equal(h.doc.documentElement.style.getPropertyValue("--size"), "14px");
  assert.equal(h.q("#right .tabs button").getAttribute("aria-pressed"), "true");
  h.click(h.btn("#left", "الإعدادات"));
  h.click(h.btn("nav", "المظهر"));
  assert.equal(h.q("nav [aria-current]").textContent, "المظهر");
  h.click(h.all(".swatch")[2]);
  assert.equal(h.all('.swatch[aria-pressed="true"]').length, 1);
  assert.equal(h.all(".swatch")[2].getAttribute("aria-pressed"), "true");
});
test("A blank provider answer is not counted as a successful turn", async (t) => {
  const h = await fixture(t, { handlers: { live: () => ({ text: "   " }) } });
  await h.send("@Astra هل وصلتك؟");
  assert.equal(h.all("#thread .err").length, 1);
  assert.equal(h.data.rooms[0].log.at(-1).error.code, "empty");
});
