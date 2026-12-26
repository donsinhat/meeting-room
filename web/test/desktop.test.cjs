const test = require("node:test"),
  assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
test("The page says at once that it is alive when the window wants to close", async (t) => {
  const h = await fixture(t),
    sent = [];
  h.w.ipc = { postMessage: (value) => sent.push(value) };
  await h.w.confirmDesktopClose();
  assert.equal(sent[0], "asked");
});
test("Close cancels on an unsent draft, then asks the host to exit once confirmed", async (t) => {
  const h = await fixture(t),
    states = [];
  h.w.ipc = {
    postMessage(v) {
      if (v !== "asked") states.push(v);
    },
  };
  h.fill("#message", "موعد A-12");
  h.w.confirm = () => false;
  await h.w.confirmDesktopClose();
  assert.deepEqual(states, ["stay"]);
  assert.equal(h.q("#message").value, "موعد A-12");
  h.w.confirm = () => true;
  await h.w.confirmDesktopClose();
  assert.deepEqual(states, ["stay", "close"]);
});
test("A closing desktop window waits for the save acknowledgement", async (t) => {
  let save;
  const h = await fixture(t, {
      handlers: {
        save: (req, s) => {
          save = () => s.push({ rev: req.rev + 1 });
        },
      },
    }),
    states = [];
  h.w.ipc = {
    postMessage(v) {
      if (v !== "asked") states.push(v);
    },
  };
  h.click(".modeTrigger");
  h.click('[data-mode="1"]');
  const close = h.w.confirmDesktopClose();
  await h.settle();
  assert.equal(states.length, 0);
  save();
  await close;
  assert.deepEqual(states, ["close"]);
});
test("One poll action, no ambiguous label and drop-downs that filter provider, defaults and duplicates", async (t) => {
  const models = inventory();
  models.push({ ...models[0], id: "default", name: "Claude (CLI default)" });
  const h = await fixture(t, { models });
  assert.equal(h.all('button[onclick="poll()"]').length, 1);
  assert.equal(h.q("#saved").hidden, true);
  assert.equal(h.all("#right .switch").length, 0);
  h.click(h.btn("#right", "إضافة مشارك"));
  assert.equal(h.all("#modelProvider option").length, 3);
  assert.deepEqual(
    h.all("#modelChoice option").map((n) => n.value),
    ["0", "3"],
  );
  h.fill("#modelProvider", "Codex", "change");
  assert.ok(h.q("#include").disabled);
  h.fill("#modelProvider", "Gemini", "change");
  assert.deepEqual(
    h.all("#modelChoice option").map((n) => n.value),
    ["5"],
  );
  h.click("#include");
  await h.settle();
  assert.equal(h.all(".member").length, 4);
  assert.deepEqual(h.data.rooms[0].members, [1, 2, 4, 5]);
});
test("Both splitters resize physically, clamp to the visible center, reset and persist widths", async (t) => {
  const h = await fixture(t);
  for (const [k, arrow] of [
    ["left", "ArrowRight"],
    ["right", "ArrowLeft"],
  ]) {
    const id = "#resize-" + k,
      attr = (n) => +h.q(id).getAttribute("aria-value" + n),
      start = attr("now");
    h.key(id, arrow);
    assert.equal(attr("now"), start + 8);
    assert.equal(JSON.parse(h.w.localStorage.getItem("meeting-room-rails"))[k], start + 8);
    h.key(id, "Home");
    assert.equal(attr("now"), attr("min"));
    h.key(id, "End");
    assert.equal(attr("now"), attr("max"));
    h.key(id, "Enter");
    assert.equal(attr("now"), start);
  }
});
test("Narrow drawer remains open across minutes inclusion changes, closes with Escape and restores focus", async (t) => {
  const h = await fixture(t);
  h.w.innerWidth = 360;
  h.w.dispatchEvent(new h.w.Event("resize"));
  h.click("[aria-controls=right]:not(.grip)");
  assert.ok(h.q("#right.open"));
  assert.equal(h.q("main").inert, true);
  h.click("#right .tabs button:nth-child(2)");
  h.click(".noteSwitch");
  assert.ok(h.q("#right.open"));
  assert.equal(h.q(".noteSwitch").getAttribute("aria-pressed"), "false");
  h.key(".noteSwitch", "Escape");
  assert.equal(h.q("main").inert, false);
  assert.equal(h.doc.activeElement.getAttribute("aria-controls"), "right");
});
test("Direct mode requires a valid mention, even after restoring legacy review state", async (t) => {
  const h = await fixture(t, {
    rooms: [{ name: "جلسة اختبار", mode: 2, review: true, members: [1, 2, 4] }],
  });
  await h.send("اختبار");
  assert.equal(h.live.length, 0);
  assert.equal(h.q("#mentions").hidden, false);
  h.key("#message", "ArrowDown");
  h.key("#message", "Enter");
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 1);
  assert.equal(h.live[0].i, 2);
  assert.equal(h.live[0].mode, "direct");
});

test("Export titles follow the active language, poll text is literal and each question has its own direction", async (t) => {
  const room = {
    name: "اجتماع بلا عنوان",
    untitled: true,
    members: [1, 2, 4],
    log: [
      { q: "Approve the **date** (A-12)?", type: 0, votes: [{ i: 2, choice: 0, reason: "موافق" }] },
      {
        q: "أي موعد؟",
        type: 1,
        opts: ["الخميس", "Saturday"],
        votes: [{ i: 1, choice: 1, reason: "بعد 09:30" }],
      },
      { q: "hidden 999", type: 0, votes: [], skip: true },
    ],
    summary: { writer: 2, text: "## Notes\n\n- A-12\n- نص بالعربية\n\n```\n1\n```", at: 3 },
  };
  const h = await fixture(t, { rooms: [room], prefs: { lang: 1 } });
  h.click("#right .tabs button:nth-child(2)");
  h.click(h.btn(".notes", "Print / PDF"));
  assert.equal(h.q("#print h1").textContent, "Untitled meeting");
  assert.deepEqual(
    h.all("#print .printPoll h3").map((el) => [el.textContent, el.dir]),
    [
      ["Approve the **date** (A-12)?", "auto"],
      ["أي موعد؟", "auto"],
    ],
  );
  assert.equal(h.q("#print .copy"), null);
  assert.equal(h.q("#print strong"), null);
  assert.doesNotMatch(h.printed[0], /hidden 999|undefined/);
  assert.ok(h.q("#print .printVote bdi"));
  assert.equal(h.live.length, 0);
});
test("A title typed by the owner is never translated during export", async (t) => {
  const h = await fixture(t, {
    prefs: { lang: 1 },
    rooms: [{ name: "مشروع مواعيد A-12", members: [2], summary: { writer: 2, text: "Ok", at: 0 } }],
  });
  h.click("#right .tabs button:nth-child(2)");
  h.click(h.btn(".notes", "Print / PDF"));
  assert.equal(h.q("#print h1").textContent, "مشروع مواعيد A-12");
});

test("Overlapping edits survive failed submission, recovery export and alternate recipient drafts", async (t) => {
  let release;
  const h = await fixture(t, {
    handlers: {
      save: (v, ws) => {
        release = () => ws.push({ error: "فشل الحفظ", code: "disconnected" });
      },
    },
  });
  h.fill("#message", "@Opus · Claude Code سؤال A-12");
  h.click("#send");
  await h.settle();
  h.fill("#message", "@Astra سؤال B-13");
  release();
  await h.settle();
  assert.equal(h.w.fieldText(h.q("#message")), "@Astra سؤال B-13");
  assert.match(h.q("#otherDraft").textContent, /Opus/);
  assert.equal(h.live.length, 0);
  h.click("#otherDraft button");
  assert.equal(h.w.fieldText(h.q("#message")), "@Opus · Claude Code سؤال A-12");
  assert.match(h.q("#otherDraft").textContent, /Astra/);
  h.click("#notice [onclick='exportState()']");
  assert.equal(h.downloads[0].name, "meetings-local.json");
  h.click("#otherDraft button");
  assert.equal(h.w.fieldText(h.q("#message")), "@Astra سؤال B-13");
  assert.equal(h.live.length, 0);
});
test("Direct mode cannot promise a group send; mixed-language poll labels derive their own direction", async (t) => {
  for (const lang of [0, 1]) {
    const h = await fixture(t, { prefs: { lang } });
    h.click(".modeTrigger");
    h.click('[data-mode="2"]');
    await h.settle();
    assert.doesNotMatch(
      h.q(".empty").textContent + " " + h.q("#message").placeholder,
      /للجميع|للغرفة|everyone|the room/,
    );
    assert.match(h.q("#message").placeholder, /@/);
    h.click('[onclick="poll()"]');
    h.fill("#q", "موعد A-12 (VIP) الساعة 09:30؟");
    h.click("dialog .primary");
    await h.settle();
    assert.equal(h.q(".poll h4").dir, "auto");
    assert.equal(h.q(".choice span").dir, "auto");
  }
});
test("An Arabic display name survives reopen and the field advertises its limit", async (t) => {
  const value = "نواف بن عبدالله بن عبدالرحمن بن عبدالعزيز السبيعي QA";
  const h = await fixture(t);
  h.click(".settingsLink");
  const name = h.q("section input");
  assert.ok(name.maxLength >= value.length);
  assert.ok(h.q("#nameLimit").textContent.includes(String(name.maxLength)));
  h.fill(name, value);
  const prefs = JSON.parse(h.w.localStorage.getItem("meeting-room-ui-v3"));
  const copy = await fixture(t, { prefs });
  copy.click(".settingsLink");
  assert.equal(copy.q("section input").value, value);
});

test("Desktop copies display preferences and splitter sizes without drafts, credentials or meeting history", async (t) => {
  const h = await fixture(t),
    emitted = [];
  h.w.meetingDesktop = true;
  h.w.ipc = {
    postMessage(str) {
      emitted.push(JSON.parse(str.slice("preferences:".length)));
    },
  };
  h.fill("#message", "confidential-test-draft");
  h.key("#resize-left", "ArrowRight");
  h.click(".settingsLink");
  h.fill("section select", "1", "change");
  assert.ok(emitted.length >= 2);
  assert.equal(emitted.at(-1).ui.lang, 1);
  assert.ok(emitted.at(-1).rails.left >= 188);
  assert.doesNotMatch(JSON.stringify(emitted), /confidential-test-draft|voiceKey|rooms|apiKey/);
});

test("Native close stays within the room and does not discard the draft on cancel", async (t) => {
  const h = await fixture(t),
    sent = [];
  h.w.meetingDesktop = true;
  h.w.ipc = { postMessage: (value) => value !== "asked" && sent.push(value) };
  h.fill("#message", "مسودة");
  const run = h.w.confirmDesktopClose();
  assert.equal(h.q("dialog.confirmAction").open, true);
  assert.match(h.q("#confirmText").textContent, /المسودات/);
  h.click(".confirmAction .outline");
  await run;
  assert.equal(h.q("dialog.confirmAction"), null);
  assert.deepEqual(sent, ["stay"]);
  assert.equal(h.q("#message").value, "مسودة");
  const again = h.w.confirmDesktopClose();
  h.click(".confirmAction .primary");
  await again;
  assert.deepEqual(sent, ["stay", "close"]);
});
test("Appearance reset preserves conversation toggles, project access and instructions", async (t) => {
  const h = await fixture(t, {
    prefs: {
      theme: 1,
      accent: 3,
      font: 2,
      size: 21,
      times: false,
      tools: false,
      plain: true,
      dense: true,
      roles: false,
      access: 1,
      instructions: "QA only",
      lang: 1,
    },
  });
  h.w.confirm = () => true;
  h.click(".settingsLink");
  h.click(h.btn("nav", "Data"));
  h.click('[onclick="resetPrefs()"]');
  await h.settle();
  const p = JSON.parse(h.w.localStorage.getItem("meeting-room-ui-v3"));
  assert.deepEqual([p.theme, p.font, p.accent, p.size], [0, 0, 0, 14]);
  assert.deepEqual(
    [p.times, p.tools, p.plain, p.dense, p.roles, p.access, p.instructions, p.lang],
    [false, false, true, true, false, 1, "QA only", 1],
  );
});
test("Typing an Arabic sentence with grouped phones keeps the transmitted text exact", async (t) => {
  const h = await fixture(t),
    txt = "موعد +966 50 000 0000 و +971 50 000 0000";
  const n = h.q("#message");
  h.fill(n, txt);
  assert.equal(n.value, txt.replace(/\+\d+ \d+ \d+ \d+/g, "\u202d$&\u202c"));
  assert.equal(n.selectionStart, n.value.length);
  n.setRangeText("تم ", 0, 0, "end");
  n.dispatchEvent(new h.w.Event("input"));
  n.setRangeText("!", n.value.length, n.value.length, "end");
  n.dispatchEvent(new h.w.Event("input"));
  h.click("#send");
  await h.settle();
  assert.equal(h.data.rooms[0].log[0].user, "تم " + txt + "!");
  assert.equal(h.all(".mine bdi[dir=ltr]").length, 2);
  assert.doesNotMatch(JSON.stringify(h.live), /[\u200e\u202c\u202d]/);
});
test("Keyboard selection announces the same active participant and does not persist after Escape", async (t) => {
  const h = await fixture(t);
  h.fill("#message", "@");
  const n = h.q("#message");
  h.key(n, "ArrowDown");
  const option = h.doc.getElementById(n.getAttribute("aria-activedescendant"));
  assert.equal(option.getAttribute("role"), "option");
  assert.equal(option.getAttribute("aria-selected"), "true");
  assert.match(option.textContent, /Astra/);
  assert.equal(h.all("#mentions [aria-selected=true]").length, 1);
  h.key(n, "Escape");
  assert.equal(n.hasAttribute("aria-activedescendant"), false);
  assert.equal(h.q("#mentions").hidden, true);
});
test("Folder permission remains paired to its path if the verifier replies late", async (t) => {
  let release;
  const h = await fixture(t, {
    handlers: {
      project: (m, s) => {
        release = () => s.push({ path: m.path });
      },
    },
  });
  h.click('[onclick="projectDialog()"]');
  h.click("#linkProject");
  assert.ok(h.q("#projectError").textContent);
  h.fill("#path", "C:\\demo");
  assert.equal(h.q("#projectError").textContent, "");
  h.fill("#permission", "0", "change");
  h.click("#linkProject");
  await h.settle();
  assert.ok(h.q("#path").disabled && h.q("#permission").disabled && h.q("#browse").disabled);
  h.q("#permission").value = "1";
  release();
  await h.settle();
  assert.deepEqual(h.data.rooms[0].project, { path: "C:\\demo", edit: false });
});
test("A blind vote cannot reveal partial results through minutes or a state export", async (t) => {
  const pending = [];
  const h = await fixture(t, {
    handlers: {
      live: (m, s) => {
        pending.push(() => s.push({ text: '{"choice":1,"reason":"SECRET-ANSWER"}' }));
      },
    },
  });
  h.click('[onclick="poll()"]');
  h.fill("#q", "تصويت تجريبي");
  h.click("dialog .primary");
  await h.settle();
  assert.equal(pending.length, 3);
  pending.shift()();
  await h.settle();
  h.click("#right .tabs button:nth-child(2)");
  assert.doesNotMatch(h.q(".notes").textContent, /SECRET-ANSWER|لم يصوّت/);
  assert.equal(h.q('[onclick="download()"]'), null);
  h.click(".settingsLink");
  h.click(h.btn("nav", "البيانات"));
  assert.equal(h.q('[onclick="exportState()"]').disabled, true);
  assert.equal(h.q("#exportWait").hidden, false);
  h.w.exportState();
  assert.equal(h.downloads.length, 0);
  pending.forEach((respond) => respond());
  await h.settle();
  assert.equal(h.q('[onclick="exportState()"]').disabled, false);
  assert.equal(h.q("#exportWait").hidden, true);
  assert.match(h.q(".notes").textContent, /SECRET-ANSWER/);
  assert.ok(h.q('[onclick="download()"]'));
});
test("Without any model, adding a participant leads to the accounts page", async (t) => {
  const h = await fixture(t, {
    models: [],
    handlers: { refresh: () => ({ models: [], confirmed: {} }) },
  });
  h.click("#right .center");
  assert.match(h.q("dialog section h3").textContent, /الحسابات/);
  h.w.eval("dlg.close()");
  await h.send("سؤال");
  assert.match(h.q("dialog section h3").textContent, /الحسابات/);
  assert.equal(h.q("#message").value, "سؤال");
});
test("The desktop window asks where to save, a browser downloads by itself", async (t) => {
  const h = await fixture(t),
    sent = [];
  h.w.fileDownload("a.md", "نص", "text/markdown");
  assert.equal(h.downloads.length, 1);
  h.w.meetingDesktop = true;
  h.w.ipc = { postMessage: (v) => sent.push(v) };
  h.w.fileDownload("محضر.md", 'سطر\n"نص"', "text/markdown");
  assert.equal(h.downloads.length, 1);
  assert.deepEqual(JSON.parse(sent[0].slice("save:".length)), {
    name: "محضر.md",
    text: 'سطر\n"نص"',
    lang: "ar",
  });
});
test("A finished export is announced, also over a dialog, and its folder can be opened", async (t) => {
  const h = await fixture(t),
    sent = [];
  h.w.ipc = { postMessage: (v) => sent.push(v) };
  h.w.downloaded("محضر - <b>x</b> - 2026-12-25.md");
  const note = h.q("#toast");
  assert.equal(note.hidden, false);
  assert.equal(note.querySelector("bdi").textContent, "محضر - <b>x</b> - 2026-12-25.md");
  assert.equal(note.querySelector("b"), null);
  assert.equal(note.querySelector("bdi bdi").textContent, "2026-12-25.md");
  assert.match(note.textContent, /انحفظ الملف/);
  note.querySelector("button").click();
  assert.deepEqual(sent, ["reveal"]);
  assert.equal(note.hidden, true);
  h.w.settings(0);
  h.w.downloaded("a.json");
  assert.equal(note.parentNode, h.q("dialog[open]"));
  h.w.settings(1);
  assert.equal(h.q("#toast"), null);
  h.w.toast("تم");
  assert.equal(note.parentNode, h.doc.body);
  assert.equal(note.textContent, "تم");
  h.w.downloaded(null);
  assert.match(note.textContent, /ما انحفظ الملف/);
  assert.equal(note.querySelector("button"), null);
});
