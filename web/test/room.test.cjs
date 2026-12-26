const test = require("node:test"),
  assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
test("Cold start discovers accounts once and sends a real request shape for every default participant", async (t) => {
  const h = await fixture(t, {
    models: inventory()
      .slice(0, 5)
      .map((m) => ({ ...m, active: false })),
  });
  assert.equal(h.all("#right .member").length, 3);
  assert.ok(h.q("#send").disabled);
  await h.send("كيف ننظم الحوار؟");
  assert.deepEqual(
    h.live.map((m) => m.i),
    [1, 2, 4],
  );
  assert.equal(h.all("#thread .agent").length, 3);
  assert.equal(h.data.rooms[0].log.length, 4);
  assert.ok(!h.q("#thread").textContent.includes("undefined"));
  assert.equal(h.q("#busy").hidden, true);
  assert.equal(h.events.filter((a) => a.op === "refresh").length, 1);
});
test("Every settings category renders, changes language, theme and voice without talking to a model", async (t) => {
  const h = await fixture(t);
  h.click(h.btn("#left", "الإعدادات"));
  for (let i = 0; i < 8; i++) {
    h.click(h.all("nav button")[i]);
    assert.ok(h.q("section h3").textContent);
  }
  h.click(h.all("nav button")[0]);
  h.fill("section select", "1", "change");
  assert.equal(h.doc.documentElement.dir, "ltr");
  assert.ok(h.q("nav").textContent.includes("Appearance"));
  h.click(h.btn("nav", "Appearance"));
  h.fill(h.q('section select[aria-label="Theme"]'), "1", "change");
  assert.ok(h.doc.documentElement.classList.contains("light"));
  h.click(h.btn("nav", "Voice"));
  h.fill("section select", "0", "change");
  assert.ok(h.q("#mic").hidden);
  h.fill("section select", "3", "change");
  await h.settle();
  assert.ok(h.q("#keyStatus").textContent.includes("No key"));
  h.click(h.btn("dialog", "Close"));
  assert.equal(h.q("dialog").open, false);
  assert.equal(h.live.length, 0);
});

test("A single failed model can retry without calling healthy ones or showing partial junk", async (t) => {
  let attempts = 0;
  const h = await fixture(t, {
    handlers: {
      live: (v, s) => {
        if (v.i === 2 && !attempts++) {
          s.push({ delta: "partial garbage" });
          return { error: "انتهت مهلة الاتصال", code: "timeout" };
        }
        return { text: "تم " + v.i };
      },
    },
  });
  await h.send("سؤال مهم");
  assert.equal(h.all(".agent .err").length, 1);
  assert.doesNotMatch(h.q("#thread").textContent, /partial garbage|حد الاستخدام/);
  h.click(h.btn("#thread", "إعادة المحاولة"));
  await h.settle();
  assert.deepEqual(
    h.live.map((m) => m.i),
    [1, 2, 4, 2],
  );
  assert.equal(h.all(".agent .err").length, 0);
  assert.equal(h.all("#thread .agent").length, 3);
  assert.doesNotMatch(h.live[3].body, /تم 1|تم 4/);
  assert.match(h.data.rooms[0].log[2].text, /تم 2/);
});
test("Mentions and keyboard navigation deliver to exactly one participant, unknown names never broadcast", async (t) => {
  const h = await fixture(t);
  await h.send("@Nobody سؤال");
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#actionError").hidden, false);
  h.fill("#message", "@");
  h.key("#message", "ArrowDown");
  h.key("#message", "Enter");
  assert.match(h.q("#message").value, /^@GPT-6\.3-Astra /);
  h.fill("#message", h.q("#message").value + "سؤال موجه");
  h.key("#message", "Enter", { shiftKey: true });
  assert.equal(h.live.length, 0);
  h.key("#message", "Enter");
  await h.settle();
  assert.deepEqual(
    h.live.map((m) => m.i),
    [2],
  );
  assert.equal(h.live[0].mode, "direct");
  await h.send("@Gemini Neon اختبار");
  assert.deepEqual(
    h.live.map((m) => m.i),
    [2, 4],
  );
});
test("Independent replies do not see new answers, next turn receives other speakers exactly once", async (t) => {
  const h = await fixture(t);
  await h.send("السؤال الأول");
  for (const v of h.live) assert.doesNotMatch(v.body, /رد من /);
  await h.send("السؤال الثاني");
  for (const v of h.live.slice(3)) {
    assert.match(v.body, /السؤال الثاني/);
    for (const i of [1, 2, 4]) assert.equal(v.body.split("رد من " + i).length, i === v.i ? 1 : 2);
  }
});
test("Turn taking is serial and includes earlier participants; review passes stay out of history prompts", async (t) => {
  const h = await fixture(t, {
    handlers: { live: (v) => ({ text: v.mode === "review" ? "[PASS]" : "رأي " + v.i }) },
  });
  h.click(".modeTrigger");
  h.click("[data-mode='1']");
  await h.send("قيّم المقترح");
  assert.equal(h.live.length, 3);
  assert.match(h.live[1].body, /رأي 1/);
  assert.match(h.live[2].body, /رأي 2/);
  h.click(".modeTrigger");
  h.click("[data-mode='3']");
  await h.send("راجع الآراء");
  assert.equal(h.live.length, 9);
  assert.deepEqual(
    h.live.slice(-3).map((x) => x.mode),
    ["review", "review", "review"],
  );
  assert.equal(h.all(".silent").length, 3);
  assert.doesNotMatch(h.q("#thread").textContent, /PASS/);
  await h.send("@Astra تابع");
  assert.equal(h.live.length, 10);
  assert.doesNotMatch(h.live.at(-1).body, /\[PASS\]/);
});
test("Stop across in-flight replies makes them retryable and releases all buttons", async (t) => {
  const held = [];
  const h = await fixture(t, {
    handlers: {
      live: (v, s) => {
        held.push(s);
        s.push({ delta: "جزء من رد" });
      },
    },
  });
  await h.send("انتظر");
  assert.equal(held.length, 3);
  assert.ok(h.q("#send").disabled);
  h.click(h.btn("#busy", "إيقاف"));
  await h.settle();
  assert.ok(held.every((s) => s.readyState === 3));
  for (const s of held) s.push({ text: "رد متأخر" });
  assert.equal(h.all(".agent .err button").length, 3);
  assert.doesNotMatch(h.q("#thread").textContent, /رد متأخر|جزء من رد/);
  assert.ok(h.q("#busy").hidden);
  assert.equal(h.data.rooms[0].log.filter((v) => v.pending).length, 0);
});
test("A change made elsewhere keeps the draft, asks no model and lets the next attempt through", async (t) => {
  const h = await fixture(t);
  h.data.rev++;
  await h.send("مسودة محمية");
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#message").value, "مسودة محمية");
  assert.equal(h.data.rooms.length, 0);
  assert.match(h.q("#actionError").textContent, /الجهاز الثاني/);
  await h.settle();
  assert.equal(h.q("#notice").hidden, true);
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 3);
  assert.deepEqual(
    h.data.rooms[0].log.filter((v) => v.user).map((v) => v.user),
    ["مسودة محمية"],
  );
});
test("Temporary save failure recovers, sends once and never duplicates a question", async (t) => {
  let fail = true;
  const h = await fixture(t, {
    handlers: {
      save: (m, s, d) => {
        if (fail) {
          fail = false;
          s.close();
          return;
        }
        d.rooms = m.rooms;
        return { rev: ++d.rev };
      },
    },
  });
  await h.send("جرّب الحفظ");
  assert.equal(h.live.length, 0);
  h.click(h.btn("#notice", "استعادة الاتصال"));
  await h.settle();
  assert.ok(h.q("#notice").hidden);
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 3);
  assert.equal(h.data.rooms[0].log.filter((v) => v.user).length, 1);
});
test("A bad initial load does not create a blank overwrite and Retry reopens saved data", async (t) => {
  let fails = true;
  const h = await fixture(t, {
    loadFailure: true,
    handlers: {
      load: (_, s, d) => {
        if (fails) {
          fails = false;
          return { error: "لا يمكن الفتح" };
        }
        return d;
      },
    },
  });
  assert.match(h.q("#alert").textContent, /لا يمكن الفتح/);
  assert.equal(h.events.length, 1);
  h.click("#alert button");
  await h.settle();
  assert.ok(h.q("#message"));
});
test("Isolated sessions omit folder, attachments, dictation and links, never refresh or visit recursively", async (t) => {
  const h = await fixture(t, { isolated: true, rooms: [{ name: "اجتماع", members: [1], msgs: [] }] });
  assert.ok(!h.q("#upload") && h.q("#mic").hidden);
  assert.deepEqual(
    h.events.map((e) => e.op),
    ["load"],
  );
  await h.send("افتح http://fixture.invalid/");
  assert.equal(h.live.length, 0);
  assert.match(h.q("#actionError").textContent, /متصفح/);
});
test("Isolated visit request carries no private project or chat content and needs a tool record", async (t) => {
  const h = await fixture(t, {
    handlers: { live: (v) => ({ text: "فتحت الصفحة", actions: v.i === 1 ? ["open"] : [] }) },
  });
  await h.send("سؤال مكتوب فقط");
  await h.send("افحص http://fixture.invalid/،");
  assert.equal(h.live.length, 6);
  for (const v of h.live.slice(3)) {
    assert.equal(v.browser.target, "http://fixture.invalid");
    assert.equal(v.project, undefined);
    assert.doesNotMatch(v.body, /سؤال مكتوب فقط/);
  }
  assert.equal(h.all(".agent .err").length, 2);
  assert.equal(h.all(".activity").length, 1);
});
test("Normal message rendering keeps code and user text inert, no images or hidden tool markup", async (t) => {
  const h = await fixture(t, {
    handlers: {
      live: (v) => ({
        text: '**اختبار**\n\n<img src=x onerror="fake()"> ![caption](https://fixture.invalid/img)\n\n```js\nconst k=1;\n```',
      }),
    },
  });
  await h.send('<button onclick="fake()">نص</button>');
  assert.equal(h.all('#thread img, #thread script, #thread [onclick="fake()"]').length, 0);
  assert.equal(h.all('#thread a:not([onclick="return showLink(this)"])').length, 0);
  assert.equal(h.all("#thread strong").length, 3);
  assert.equal(h.all("pre code").length, 3);
  assert.equal(h.all("pre .copy").length, 3);
});
test("Deleting a meeting removes it from storage, keeps the others and never leaves an empty list", async (t) => {
  const h = await fixture(t, {
    rooms: ["A", "B", "C"].map((name) => ({
      name,
      members: [1],
      log: [{ user: "text of " + name, time: "" }],
      selectedForVisit: name === "B",
    })),
  });
  const saved = () =>
    h.events
      .filter((v) => v.op === "save")
      .at(-1)
      ?.rooms.map((v) => v.name);
  const remove = async (i, answer) => {
    h.w.confirm = () => answer;
    h.w.roomMenu(i);
    h.q("dialog .danger").click();
    await h.settle();
  };
  await remove(1, false);
  assert.equal(h.w.eval("rooms.length"), 3);
  h.w.eval("dlg.close()");
  await remove(0, true);
  assert.deepEqual(saved(), ["B", "C"]);
  assert.equal(h.w.eval("r().name"), "B");
  await remove(0, true);
  assert.deepEqual(saved(), ["C"]);
  assert.equal(h.w.eval("r().name"), "C");
  await remove(0, true);
  assert.equal(h.w.eval("rooms.length"), 1);
  assert.equal(h.w.eval("r().untitled && r().log.length === 0"), true);
  assert.doesNotMatch(JSON.stringify(h.events.filter((v) => v.op === "save").at(-1)), /text of/);
});
test("A full history can be made smaller, and saving goes on", async (t) => {
  const h = await fixture(t, {
    rooms: [
      { name: "Old", members: [1], log: [{ user: "x".repeat(6_900_000), time: "" }] },
      { name: "New", members: [1], log: [], selectedForVisit: true },
    ],
  });
  h.w.eval('r().log.push({ user: "y".repeat(200000), time: "" }); void persist()');
  await h.settle();
  assert.equal(h.w.eval("saveIssue.code"), "size");
  h.w.confirm = () => true;
  const more = h.doc.querySelector(".roomRow .more");
  assert.equal(more.disabled, false);
  more.click();
  h.q("dialog .danger").click();
  await h.settle();
  assert.equal(h.w.eval("saveIssue"), null);
  const rooms = h.events.filter((v) => v.op === "save").at(-1).rooms;
  assert.deepEqual(
    rooms.map((v) => [v.name, v.log.length]),
    [["New", 1]],
  );
});
test("The approval window spells out hidden characters and leaves ordinary text alone", async (t) => {
  const h = await fixture(t);
  const shown = (text) => h.w.eval("plainly")(text);
  assert.equal(shown("سعر 125.50 ر.س\n\tif (a < b)"), "سعر 125.50 ر.س\n\tif (a &lt; b)");
  assert.equal(shown("one\r\ntwo"), "one\ntwo");
  assert.equal(shown("👩‍💻 ❤️"), "👩‍💻 ❤️");
  assert.equal(
    shown("a\u202eb\u200bc\u2066"),
    "a<mark>U+202E</mark>b<mark>U+200B</mark>c<mark>U+2066</mark>",
  );
  assert.equal(shown("\u2800\u{1d173}"), "<mark>U+2800</mark><mark>U+1D173</mark>");
  assert.equal(shown("x\u{e0041}\ry"), "x<mark>U+E0041</mark><mark>U+000D</mark>y");
});
test("A participant that reports work is not given up", async (t) => {
  const waits = [];
  const h = await fixture(t, { handlers: { live: () => undefined } });
  const real = h.w.setTimeout;
  h.w.setTimeout = (f, ms, ...rest) => {
    waits.push(ms);
    return real(f, ms, ...rest);
  };
  await h.send("سؤال");
  const channel = h.w.eval("[...channels.values()][0]");
  const before = waits.filter((ms) => ms === 200000).length;
  channel.ws.onmessage({ data: '{"working":true}' });
  assert.equal(waits.filter((ms) => ms === 200000).length, before + 1);
  assert.equal(h.w.eval("!!current"), true);
  h.w.stop();
  await h.settle();
});
test("Export names are safe on Windows and carry the meeting and the day", async (t) => {
  const h = await fixture(t, {
    rooms: [{ name: 'موعد A-12: "خطة" / <نهائي>?..', members: [1], log: [{ user: "x", time: "" }] }],
  });
  const day = h.w.eval("today()");
  assert.equal(h.w.fileName("محضر"), `محضر - موعد A-12 خطة نهائي - ${day}.md`);
  h.w.eval('r().name = "a".repeat(300)');
  assert.ok(h.w.fileName("Minutes").length < 120);
  h.w.eval('r().name = "???"');
  assert.equal(h.w.fileName("Minutes"), `Minutes - ${day}.md`);
});
test("Two addressed names are pointed out instead of dropping the second", async (t) => {
  const h = await fixture(t, { rooms: [{ name: "A", members: [2, 4], log: [] }] });
  const [one, two] = h.w.eval("r().members.map(nick)");
  for (const text of [`@${one} @${two} سؤال`, `@${one}، و @${two} سؤال`]) {
    await h.send(text);
    assert.equal(h.live.length, 0, text);
    assert.match(h.doc.body.textContent, /لمشارك واحد/);
    assert.equal(h.w.fieldText(h.q("#message")), text);
  }
  await h.send(`@${one} وش رأيك في كلام @${two}؟`);
  assert.equal(h.live.length, 1);
});
test("A link in a reply shows its whole address and opens only after a second click", async (t) => {
  const text =
    "[المصدر](https://example.com/a?b=c) [bad](javascript:alert(1)) [mail](mailto:a@b.c) [x](file:///C:/x)";
  const h = await fixture(t, {
      rooms: [{ name: "A", members: [1], log: [{ agent: 1, text, time: "" }] }],
    }),
    sent = [];
  h.w.HTMLDialogElement.prototype.showModal ||= function () {
    this.open = true;
  };
  h.w.ipc = { postMessage: (v) => sent.push(v) };
  h.w.meetingDesktop = true;
  const links = h.all("#thread .response a");
  assert.equal(h.all('#thread a[href^="javascript"], #thread a[href^="file"]').length, 0);
  assert.equal(h.w.showLink(links.at(-1)), false);
  assert.equal(h.q("dialog.confirmAction"), null);
  links[0].dispatchEvent(new h.w.MouseEvent("click", { bubbles: true, cancelable: true }));
  const popup = h.q("dialog.confirmAction");
  assert.equal(popup.querySelector("bdi").textContent, "https://example.com/a?b=c");
  assert.deepEqual(sent, []);
  popup.querySelector(".primary").click();
  assert.deepEqual(sent, ["open:https://example.com/a?b=c"]);
  const middle = new h.w.MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true });
  links[0].dispatchEvent(middle);
  assert.equal(middle.defaultPrevented, true);
  assert.ok(h.q("dialog.confirmAction"));
});
test("Versions and names with numbers stay in one piece inside Arabic", async (t) => {
  const h = await fixture(t);
  const pieces = (text) => {
    const d = h.doc.createElement("div");
    d.innerHTML = h.w.eval("literalMarkup")(text);
    assert.equal(d.textContent, text);
    return [...d.querySelectorAll("bdi")].map((el) => el.textContent);
  };
  for (const token of ["v1.2.3", "v20.11.1", "file.v2.1.txt", "gpt-6.3-astra", "1.5x", "1.2.3-rc1"])
    assert.deepEqual(pieces(`حدّث ${token} اليوم`), [token], token);
  assert.deepEqual(pieces("example.com/v1.2.3/a في الموقع"), ["example.com/v1.2.3/a"]);
  // Long lines made of parts must not hold the page.
  const started = performance.now();
  for (const part of ["-", "a-", "1.", "a1-", "a.1.1-"]) pieces(part.repeat(40000 / part.length));
  assert.ok(performance.now() - started < 4000);
  assert.deepEqual(pieces("موعد A-12 (VIP) الساعة 09:30–10:15"), ["09:30–10:15"]);
  assert.deepEqual(pieces("التاريخ 2026-12-25 والسعر 125.50 ر.س والمقاس 320x180"), [
    "2026-12-25",
    "125.50",
    "320x180",
  ]);
});
test("Saving a participant writes only what was changed in this form", async (t) => {
  const h = await fixture(t, { rooms: [{ name: "A", members: [1], log: [] }] });
  h.w.member(1);
  h.w.eval('r().roles[1] = "محامي"');
  h.q("#level").value = "2";
  h.w.saveMember(1);
  await h.settle();
  assert.equal(h.w.eval("r().roles[1]"), "محامي");
  assert.equal(h.w.eval("r().efforts[1]"), "high");
  h.w.member(1);
  h.q("#role").value = "";
  h.w.saveMember(1);
  assert.equal(h.w.eval("r().roles[1]"), "");
});
test("Naming with Enter, days in the history and literal poll names in exports", async (t) => {
  const h = await fixture(t);
  h.w.newRoom();
  h.q("#titleBox").value = "**خطة** <b>";
  const enter = new h.w.KeyboardEvent("keydown", { key: "Enter", cancelable: true, bubbles: true });
  h.q("#titleBox").dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, true);
  assert.equal(h.w.eval("r().name"), "**خطة** <b>");
  await h.send("سؤال");
  const log = h.w.eval("r().log");
  assert.ok(log.length > 1 && log.every((a) => a.day === h.w.eval("today()")));
  assert.match(h.w.report(true), /^# \\\*\\\*خطة\\\*\\\* \\<b\\>\n/);
});
