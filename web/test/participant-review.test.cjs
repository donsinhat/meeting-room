const test = require("node:test"),
  assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs");
test("An unsent multi-choice poll survives dismissal within its room only", async (t) => {
  const h = await fixture(t),
    w = h.w,
    ref = "المرجع https://example.invalid/example/",
    choices = "أحمر\n\nأزرق\n";
  const answers = [];
  w.confirm = () => false;
  w.ipc = { postMessage: (m) => m !== "asked" && answers.push(m) };
  w.poll();
  h.fill("#q", "موعد A-12 الساعة 09:30");
  h.fill("#ref", ref);
  h.fill("#kind", "1", "change");
  h.fill("#opts textarea", choices);
  h.click("#blind");
  h.q("dialog").close();
  await h.settle();
  await w.confirmDesktopClose();
  assert.deepEqual(answers, ["stay"]);
  assert.equal(h.live.length, 0);
  w.newRoom();
  h.fill("#titleBox", "مستقل");
  w.saveRoom(-1);
  await h.settle();
  w.poll();
  assert.equal(h.q("#q").value, "");
  assert.equal(JSON.stringify(h.data.rooms).includes("A-12"), false);
  h.q("dialog").close();
  w.go(1);
  await h.settle();
  w.poll();
  assert.equal(h.q("#q").value, "موعد A-12 الساعة 09:30");
  assert.equal(w.fieldText(h.q("#ref")), ref);
  assert.equal(h.q("#kind").value, "1");
  assert.equal(h.q("#opts textarea").value, choices);
  assert.equal(h.q("#blind").checked, false);
  await w.launch();
  await h.settle();
  assert.equal(h.live.length, 3);
  w.poll();
  assert.equal(h.q("#q").value, "");
  assert.equal(h.q("#ref").value, "");
});
test("Mixed text round trip keeps supplied marks and escapes HTML around technical runs", async (t) => {
  const h = await fixture(t),
    w = h.w;
  const text =
    "رابط https://example.invalid/a/?x=4&y=2/، المقاس 390×700، " +
    String.fromCharCode(0x200e) +
    "+966 50 000 0000 <span>مثال</span>";
  h.fill("#message", text);
  assert.equal(w.fieldText(h.q("#message")), text);
  const d = h.doc.createElement("div");
  d.innerHTML = w.literalMarkup(text);
  assert.equal(d.textContent, text);
  assert.equal(d.querySelector("span"), null);
  assert.deepEqual(
    [...d.querySelectorAll("bdi[dir=ltr]")].map((el) => el.textContent),
    ["https://example.invalid/a/?x=4&y=2/", "390×700", "+966 50 000 0000"],
  );
  d.innerHTML = w.rich('نقاش `موعد A-12 الساعة 09:30`\n\n```\nlet s = "عربي";\n```');
  assert.equal(d.querySelector("p code").dir, "auto");
  assert.equal(d.querySelector("pre").dir, "ltr");
  assert.equal(d.querySelector("pre code").textContent, 'let s = "عربي";\n');
});
test("Member dismissal restores people, mention commits and focuses the composer", async (t) => {
  const h = await fixture(t),
    w = h.w;
  w.innerWidth = 390;
  w.panel("right");
  w.member(1);
  h.fill("#role", "دور مؤقت");
  h.q("dialog").close();
  await h.settle();
  assert.ok(h.q("#right.open"));
  w.member(1);
  assert.equal(h.q("#role").value, "");
  h.fill("#role", "مراجع");
  h.click("dialog .memberActions .outline");
  await h.settle();
  assert.equal(h.q("#right.open"), null);
  assert.equal(h.data.rooms[0].roles[1], "مراجع");
  assert.equal(h.doc.activeElement, h.q("#message"));
  assert.match(h.q("#message").value, /^@/);
  assert.equal(h.live.length, 0);
});
test("An explicit recovery copy includes unsent names and poll text without file contents", async (t) => {
  const h = await fixture(t),
    w = h.w;
  w.poll();
  h.fill("#q", "تصويت مؤقت");
  h.q("dialog").close();
  await h.settle();
  const bytes = new TextEncoder().encode("private draft");
  await w.attach({
    files: [{ name: "demo.txt", size: bytes.length, arrayBuffer: async () => bytes.buffer }],
  });
  const exported = async () => {
    w.exportState();
    const reader = new w.FileReader();
    const value = new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
    });
    reader.readAsText(h.downloads.at(-1).blob);
    return JSON.parse(await value)[0];
  };
  const copy = await exported();
  assert.equal(copy.pollDraft.q, "تصويت مؤقت");
  assert.equal(copy.attachments[0], "demo.txt");
  assert.ok(!JSON.stringify(copy).includes("private draft"));
  w.poll();
  h.fill("#q", "");
  h.q("dialog").close();
  assert.ok(!(await exported()).pollDraft);
});

test("The name at the beginning does not set the language of an addressed question", async (t) => {
  const h = await fixture(t),
    w = h.w,
    arabic = "@Gemini Neon موعد الاجتماع من 09:30 إلى 10:45 في A-12.";
  h.fill("#message", arabic);
  assert.equal(h.q("#message").dir, "rtl");
  assert.equal(w.fieldText(h.q("#message")), arabic);
  h.click("#send");
  await h.settle();
  assert.deepEqual(
    h.live.map((m) => m.i),
    [4],
  );
  assert.ok(h.live[0].body.includes(arabic));
  assert.equal(h.data.rooms[0].log[0].user, arabic);
  assert.equal(h.q(".mine > bdi").dir, "rtl");
  assert.equal(h.q(".mine > bdi > bdi").textContent, "@Gemini Neon");
  h.fill("#message", "@Gemini Neon Meeting in A-12.");
  assert.equal(h.q("#message").dir, "auto");
});
test("Project cost must not hide who receives a message, including a mention on line two", async (t) => {
  const h = await fixture(t);
  h.w.assignProject({ path: "C:\\QA", edit: false });
  await h.settle();
  h.fill("#message", "هل وصل؟\n@Astra");
  assert.match(h.q("#foot").textContent, /للجميع.*3.*@.*المشروع/);
  h.fill("#message", "@Astra هل وصل؟");
  assert.match(h.q("#foot").textContent, /Astra.*المشروع/);
  h.click("#send");
  await h.settle();
  assert.deepEqual(
    h.live.map((m) => m.i),
    [2],
  );
});
test("A delayed project check shows progress, reports an error and allows another try", async (t) => {
  let reply;
  const h = await fixture(t, {
    handlers: {
      project: (msg, channel) => {
        reply = () => channel.push({ error: "مجلد غير متاح" });
      },
    },
  });
  h.w.projectDialog();
  h.fill("#path", "C:\\QA");
  h.click("#linkProject");
  await h.settle();
  assert.equal(h.q("#linkProject").getAttribute("aria-busy"), "true");
  assert.match(h.q("#linkProject").textContent, /التحقق/);
  reply();
  await h.settle();
  assert.ok(!h.q("#linkProject").hasAttribute("aria-busy"));
  assert.ok(!h.q("#linkProject").disabled);
  assert.ok(h.q("#projectError").textContent);
});

test("Arabic booking IDs, signs and international phones stay exact in fields, chat, rich replies and raw requests", async (t) => {
  const h = await fixture(t),
    w = h.w,
    box = h.q("#message");
  const runs = [
    "123-456",
    "456-123",
    "2026-12-23",
    "-125.50",
    "−3.5%",
    "+966500000000",
    "+٩٦٦ ٥٠ ٠٠٠ ٠٠٠٠",
    "+1 (555) 000-0000",
  ];
  const text = "قارن " + runs.join("، ") + " مع A-12.";
  h.fill(box, text);
  assert.equal(w.fieldText(box), text);
  assert.equal(box.value.replace(/[\u202c\u202d]/gu, ""), text);
  assert.equal((box.value.match(/\u202d/g) || []).length, runs.length);
  const div = h.doc.createElement("div");
  for (const markup of [w.literalMarkup(text), w.rich(text)]) {
    div.innerHTML = markup;
    assert.deepEqual(
      [...div.querySelectorAll("bdi.numericRun")].map((n) => n.textContent),
      runs,
    );
    assert.equal(div.textContent.trim(), text);
  }
  const at = box.value.indexOf("456-123");
  box.setRangeText("225-111", at, at + 7, "end");
  box.dispatchEvent(new w.Event("input", { bubbles: true }));
  const edited = text.replace("456-123", "225-111");
  assert.equal(w.fieldText(box), edited);
  box.select();
  let copied;
  box.oncopy({
    currentTarget: box,
    clipboardData: { setData: (_, v) => (copied = v) },
    preventDefault() {},
  });
  assert.equal(copied, edited);
  h.click("#send");
  await h.settle();
  assert.equal(h.data.rooms[0].log[0].user, edited);
  assert.equal(h.q(".mine > bdi").textContent, edited);
  assert.equal(JSON.stringify(h.live).includes("\u202d"), false);
});
test("A linked folder identifies itself and a stale direct recipient can be replaced", async (t) => {
  const { inventory } = require("./fixture.cjs");
  const models = inventory();
  models[1].active = false;
  const h = await fixture(t, {
    models,
    handlers: { refresh: () => ({ models, confirmed: { Claude: true, Codex: true, Gemini: true } }) },
    rooms: [
      { name: "QA", members: [1, 2, 4], log: [], project: { path: "C:\\Demo\\TEST-1", edit: false } },
    ],
  });
  const button = h.q('button[onclick="projectDialog()"]');
  assert.match(button.getAttribute("aria-label"), /إدارة المشروع.*TEST-1/);
  assert.equal(button.title, button.getAttribute("aria-label"));
  await h.send("@" + h.w.nick(1) + " مثال");
  assert.equal(h.live.length, 0);
  assert.match(h.q("#actionError").textContent, /اختر مشاركًا آخر/);
  assert.equal(h.w.fieldText(h.q("#message")), "@" + h.w.nick(1) + " مثال");
  h.w.pick(2);
  assert.equal(h.w.fieldText(h.q("#message")), "@GPT-6.3-Astra مثال");
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 1);
});

test("Mixed paths and coordinate tuples preserve real values in editing, copying, replies and requests", async (t) => {
  const h = await fixture(t),
    w = h.w,
    box = h.q("#message");
  const pairs = ["(25.40, 36.78)", "(−١٢٫٧، ٣٤٫٥)", "(-5, +19)"];
  const paths = ["C:\\مجلد\\ثان\\file.txt", "C:\\مجلد\\تجربة.txt", '"D:\\Team QA\\بحث جديد\\test.log"'];
  const input = "المكان " + pairs.join(" ثم ") + " في " + paths.join(" أو ") + " الآن.";
  h.fill(box, input);
  assert.equal(w.fieldText(box), input);
  assert.equal(box.value.replace(/\p{Bidi_Control}/gu, ""), input);
  for (const html of [w.literalMarkup(input), w.rich(input)]) {
    const div = h.doc.createElement("div");
    div.innerHTML = html;
    assert.equal(div.textContent.trim(), input);
    assert.deepEqual(
      [...div.querySelectorAll("bdi.numericRun")].map((el) => el.textContent),
      pairs,
    );
    assert.deepEqual(
      [...div.querySelectorAll('bdi[dir="ltr"]:not(.numericRun)')].map((el) => el.textContent),
      paths,
    );
    assert.deepEqual(
      [...div.querySelectorAll('span[dir="ltr"]')].map((el) => el.textContent),
      ["مجلد", "ثان", "مجلد", "تجربة.txt", "بحث جديد"],
    );
  }
  const index = box.value.indexOf("مجلد");
  box.setRangeText("عربي", index, index + 4, "end");
  box.dispatchEvent(new w.Event("input", { bubbles: true }));
  const edited = input.replace("مجلد", "عربي");
  assert.equal(w.fieldText(box), edited);
  let copied;
  box.select();
  box.oncopy({
    currentTarget: box,
    clipboardData: { setData: (_, v) => (copied = v) },
    preventDefault() {},
  });
  assert.equal(copied, edited);
  h.click("#send");
  await h.settle();
  assert.equal(h.data.rooms[0].log[0].user, edited);
  assert.equal(h.q(".mine > bdi").textContent, edited);
  assert.equal(/[\u202c\u202d\u2066\u2069]/u.test(JSON.stringify(h.live)), false);
});

test("Soft breaks in a bilingual reply keep emphasis, code and each paragraph's direction", async (t) => {
  const { w, doc } = await fixture(t);
  const d = doc.createElement("div");
  d.innerHTML = w.rich("**غدًا** (25.40, 36.78)\nControl (51.47, -0.45)\n\n```\nfirst\nثاني\n```");
  assert.equal(d.querySelectorAll("p > .replyLine[dir=auto]").length, 2);
  assert.equal(d.querySelector("p strong").textContent, "غدًا");
  assert.equal(d.querySelector("p").textContent, "غدًا (25.40, 36.78)\nControl (51.47, -0.45)");
  assert.equal(d.querySelector("pre code").textContent, "first\nثاني\n");
});

test("One interval, quantity or absolute path stays whole in mixed drafts, sent text, and minutes", async (t) => {
  const h = await fixture(t),
    w = h.w,
    box = h.q("#message");
  const tokens = [
    "09:30-10:45",
    "09:30 – 10:45",
    "٠٨:١٥–١٧:٣٠",
    "12.5MB",
    "12.5 MB",
    "١٢٫٥MB",
    "-25.50 SAR",
    "/docs/A-12/file.txt",
    "./docs/مجلد/تقرير.txt",
  ];
  const text = tokens.map((x) => "القيمة " + x + " هنا").join("\n");
  h.fill(box, text);
  assert.equal(w.fieldText(box), text);
  assert.equal(box.value.replace(/\p{Bidi_Control}/gu, ""), text);
  for (const html of [w.literalMarkup(text), w.rich(text)]) {
    const div = h.doc.createElement("div");
    div.innerHTML = html;
    assert.deepEqual(
      [...div.querySelectorAll('bdi[dir="ltr"]')].map((el) => el.textContent),
      tokens,
    );
    assert.equal(div.textContent.trim(), text);
  }
  const at = box.value.indexOf("10:45");
  box.setRangeText("11:15", at, at + 5, "end");
  box.dispatchEvent(new w.Event("input", { bubbles: true }));
  const edited = text.replace("10:45", "11:15");
  assert.equal(w.fieldText(box), edited);
  h.click("#send");
  await h.settle();
  assert.equal(h.data.rooms[0].log[0].user, edited);
  assert.equal(h.q(".mine > bdi").textContent, edited);
  assert.equal(/[\u202c\u202d\u2066\u2069]/u.test(JSON.stringify(h.live)), false);
});

test("A bilingual list keeps its marker edge, nested markup and individual reading directions", async (t) => {
  const { w, doc } = await fixture(t);
  const d = doc.createElement("div");
  d.innerHTML = w.rich(
    "- الفترة 09:30–10:45\n- الحجم 12.5MB\n- **Duration** 09:30–10:45\n- Size 12.5MB\n  - Path /docs/A-12/file.txt",
  );
  assert.equal(d.querySelector("ul").dir, "rtl");
  assert.equal(d.querySelectorAll("li > bdi[dir=auto]").length, 5);
  assert.equal(d.querySelector("li > bdi strong").textContent, "Duration");
  assert.equal(d.querySelector("li > ul > li > bdi").textContent.trim(), "Path /docs/A-12/file.txt");
  assert.equal(d.querySelector("li > bdi > ul"), null);
  assert.equal(d.querySelector("strong").parentElement.textContent.trim(), "Duration 09:30–10:45");
});
test("Unquoted mixed directory names and numbered files stay whole without swallowing prose", async (t) => {
  const { w, doc } = await fixture(t);
  const examples = [
    "C:\\مجلد A\\test-12.txt",
    "D:\\ملف مشترك 02\\Docs\\v1.txt",
    "2025.xlsx",
    "12.pdf",
    "١٢.pdf",
  ];
  const s = "افتح " + examples.join(" ثم ") + " الآن.";
  for (const markup of [w.rich(s), w.literalMarkup(s)]) {
    const div = doc.createElement("div");
    div.innerHTML = markup;
    assert.deepEqual(
      [...div.querySelectorAll("bdi")].map((e) => e.textContent),
      examples,
    );
    assert.equal(div.textContent.trim(), s);
  }
});
test("Addressing an Arabic draft preserves English paragraph direction, clipboard and request", async (t) => {
  const h = await fixture(t),
    box = h.q("#message"),
    s = "@Gemini Neon السطر الأول\nEnglish follows — thanks.\nA simple question?\nالنهاية";
  h.fill(box, s);
  assert.equal(box.dir, "auto");
  assert.equal(h.w.fieldText(box), s);
  assert.equal(box.value.replace(/\p{Bidi_Control}/gu, ""), s);
  box.select();
  let copy;
  box.oncopy({
    currentTarget: box,
    clipboardData: { setData: (_, v) => (copy = v) },
    preventDefault() {},
  });
  assert.equal(copy, s);
  h.click("#send");
  await h.settle();
  assert.equal(h.live.length, 1);
  assert.equal(h.data.rooms[0].log[0].user, s);
  assert.equal(JSON.stringify(h.live).includes("\u200f"), false);
});
