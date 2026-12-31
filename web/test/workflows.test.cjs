const test = require("node:test"),
  assert = require("node:assert/strict");
const { fixture, inventory } = require("./fixture.cjs");
const startPoll = async (h, kind = 0, v = "هل نكمل؟", choices = "") => {
  h.click(h.btn(".tools", "تصويت"));
  h.fill("#q", v);
  h.fill("#kind", String(kind), "change");
  if (choices) h.fill("#opts textarea", choices);
  h.click(h.btn("dialog", "بدء التصويت"));
  await h.settle();
};
test("Blind poll hides pending votes, excludes invalid responses and permits a targeted retry", async (t) => {
  let last,
    bad = true;
  const h = await fixture(t, {
    handlers: {
      live: (m, s) => {
        if (m.i === 4 && !last) {
          last = s;
          return;
        }
        if (m.i === 2 && bad) return { text: '{"choice":3,"reason":"غير صالح"}' };
        return { text: '```json\n{"choice":1,"reason":"نعم أولاً"}\n```' };
      },
    },
  });
  await startPoll(h);
  assert.doesNotMatch(h.q("#thread").textContent, /نعم أولاً|choice|غير صالح/);
  assert.equal(h.all(".choice").length, 0);
  last.push({ text: "2 — لا الآن" });
  await h.settle();
  assert.equal(h.all(".choice").length, 2);
  assert.equal(h.all(".choice b")[0].textContent, "50%");
  assert.equal(h.all(".choice b")[1].textContent, "50%");
  assert.equal(h.all(".poll .err").length, 1);
  bad = false;
  h.click(h.btn("#thread", "إعادة التصويت"));
  await h.settle();
  assert.equal(h.all(".poll .err").length, 0);
  assert.deepEqual(
    h.live.map((m) => m.i),
    [1, 2, 4, 2],
  );
  assert.equal(h.all(".choice b")[0].textContent, "67%");
  assert.doesNotMatch(h.live.at(-1).body, /نعم أولاً|لا الآن/);
  assert.doesNotMatch(h.q("#thread").textContent, /choice|reason|```/);
});
test("Custom poll requires distinct options, exposes a reference as plain text and orders sequential votes", async (t) => {
  const h = await fixture(t);
  await startPoll(h, 1, "أي خيار؟", "أ\nأ");
  assert.equal(h.live.length, 0);
  assert.ok(h.q("dialog").open);
  h.fill("#ref", "https://fixture.invalid/notes");
  h.fill("#opts textarea", "أ\nب\nج");
  h.click("#blind");
  h.click(h.btn("dialog", "بدء التصويت"));
  await h.settle();
  assert.equal(h.all(".choice").length, 3);
  assert.equal(h.live[0].browser, undefined);
  assert.doesNotMatch(h.live[0].body, /Previous votes/);
  assert.match(h.live[1].body, /Previous votes/);
  assert.match(h.live[1].body, /https:\/\/fixture.invalid\/notes/);
});
test("1-10 rating accepts 10 and never leaks hidden instructions in output", async (t) => {
  const h = await fixture(t, { handlers: { live: (v) => ({ text: '{"choice":10,"reason":"متفق"}' }) } });
  await startPoll(h, 2, "كم تقييمك؟");
  assert.equal(h.all(".choice").length, 10);
  assert.equal(h.all(".choice b").at(-1).textContent, "100%");
  assert.doesNotMatch(h.q("#thread").textContent, /JSON|choice|reason/);
});
test("Minutes respect the toggle, use only one model call and support Markdown, print and reload", async (t) => {
  const h = await fixture(t);
  h.click("#right .tabs button:nth-child(2)");
  h.click(".noteSwitch");
  await h.send("سطر غير مُدرج");
  h.click(".noteSwitch");
  await h.send("سطر مُدرج");
  await startPoll(h);
  assert.equal(h.live.filter((m) => m.mode === "minutes").length, 0);
  h.click(h.btn("#right", "المحضر"));
  h.fill("#writer", "1", "change");
  h.click(h.btn("#right", "كتابة المحضر"));
  await h.settle();
  const writes = h.live.filter((m) => m.mode === "minutes");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].i, 2);
  assert.doesNotMatch(writes[0].body, /غير مُدرج/);
  assert.match(writes[0].body, /سطر مُدرج/);
  assert.match(writes[0].body, /هل نكمل/);
  assert.match(h.q(".notes").textContent, /تصويت ناجح/);
  h.click(h.btn(".notes", "Markdown"));
  assert.match(h.downloads.at(-1).name, /^محضر - .+ - \d{4}-\d\d-\d\d\.md$/);
  h.click(h.btn(".notes", "طباعة / PDF"));
  assert.match(h.printed[0], /تصويت ناجح/);
  assert.match(h.printed[0], /هل نكمل/);
  const restored = await fixture(t, { rooms: h.data.rooms });
  restored.click(restored.btn("#right", "المحضر"));
  assert.match(restored.q(".notes").textContent, /تصويت ناجح/);
  assert.equal(restored.live.length, 0);
});
test("Room names, roles, effort selection and member removal survive reload, switching preserves a draft", async (t) => {
  const h = await fixture(t);
  h.fill("#message", "مسودة");
  h.click(h.btn("#left", "اجتماع جديد"));
  h.fill("#titleBox", "<مساحة>");
  h.fill("#groupBox", "فريق");
  h.click(h.btn("dialog", "إنشاء"));
  h.click(h.all("#right .member")[1]);
  h.fill("#role", "مراجع");
  h.fill("#level", "2", "change");
  h.click(h.btn("dialog", "حفظ"));
  h.click(h.all("#right .member")[0]);
  h.click(h.btn("dialog", "إزالة من الاجتماع"));
  h.click(h.btn("#right", "إضافة مشارك"));
  h.fill("#modelProvider", "Claude", "change");
  h.fill("#modelChoice", "3", "change");
  assert.match(h.q("#modelChoice option:checked").textContent, /Sonnet 5\.6/);
  h.click("#include");
  assert.ok(!h.q("dialog").open);
  await h.send("هل أنت هنا؟");
  assert.deepEqual(
    h.live.map((m) => m.i),
    [2, 4, 3],
  );
  assert.equal(h.live[0].effort, "high");
  assert.match(h.live[0].body, /مراجع/);
  h.click(h.btn("#left", "اجتماع جديد").closest("#left").querySelectorAll(".roomRow .grow")[1]);
  await h.settle();
  assert.equal(h.q("#message").value, "مسودة");
  assert.equal(h.q("#thread .agent"), null);
  const h2 = await fixture(t, { rooms: h.data.rooms });
  h2.click(h2.all(".roomRow .grow")[0]);
  await h2.settle();
  assert.equal(h2.q("h1").textContent, "<مساحة>");
  assert.match(h2.q("#right").textContent, /مراجع/);
  assert.equal(h2.all(".agent").length, 3);
});
test("A scoped change can be dismissed, reopened and denied. Only the matching ID is sent", async (t) => {
  let decision;
  const h = await fixture(t, {
    handlers: {
      live: (m, s) => {
        s.push({ activity: "replace", path: "one.txt" });
        s.push({
          approval: { root: "fixture", path: "one.txt", line: 4, before: "a", after: "b", id: 6 },
        });
      },
      decision: (m, s) => {
        decision = m;
        s.push({ decision: "رفض المستخدم", path: "one.txt" });
        return { text: "لم يتم التعديل" };
      },
    },
  });
  h.click(h.btn(".tools", "ربط المشروع"));
  h.fill("#path", "C:\\Fixture");
  h.fill("#permission", "1", "change");
  h.click("#linkProject");
  await h.settle();
  await h.send("@Astra عدّل");
  assert.deepEqual(h.live[0].project, { path: "C:\\Fixture", edit: true });
  assert.ok(h.q("#approve"));
  assert.match(h.q("dialog").textContent, /one.txt/);
  h.click(h.btn("dialog", "إغلاق"));
  await h.settle();
  assert.equal(decision, undefined);
  h.click("#busy .outline");
  assert.ok(h.q("#approve"));
  h.click(h.btn("dialog", "رفض"));
  await h.settle();
  assert.deepEqual(decision, { approve: false, id: 6 });
  assert.match(h.q("#thread").textContent, /لم يتم التعديل/);
  assert.equal(h.data.rooms[0].audit.length, 1);
  h.click(h.btn(".tools", "إدارة المشروع · \u2068Fixture\u2069"));
  h.click(h.btn("dialog", "فصل المشروع"));
  await h.settle();
  assert.equal(h.data.rooms[0].project, undefined);
});
test("Read-only project requests cannot silently approve a change", async (t) => {
  let decision;
  const h = await fixture(t, {
    handlers: {
      live: (m, s) => {
        s.push({ approval: { id: 10 } });
      },
      decision: (m) => {
        decision = m;
        return { text: "قراءة فقط" };
      },
    },
  });
  h.click(h.btn(".tools", "ربط المشروع"));
  h.fill("#path", "C:\\Fixture");
  h.click("#linkProject");
  await h.settle();
  await h.send("@Astra اختبار");
  assert.deepEqual(decision, { id: 10, approve: false });
  assert.ok(!h.q("#approve"));
});
test("Pending messages and polls from interrupted sessions are surfaced instead of hanging", async (t) => {
  const h = await fixture(t, {
    rooms: [
      {
        name: "سابق",
        members: [2],
        log: [
          { user: "نص" },
          { agent: 2, pending: true, source: 0, text: "partial" },
          { q: "سؤال", type: 0, votes: [{ i: 2, pending: true }] },
        ],
      },
    ],
  });
  assert.equal(h.all("#thread .err").length, 2);
  assert.doesNotMatch(h.q("#thread").textContent, /partial/);
  assert.ok(h.q("#busy").hidden);
});
test("Arbitrary attachments, even empty and large files, use separate storage and survive reload", async (t) => {
  const h = await fixture(t);
  let sent = 0;
  h.w.sendFile = async (job, file) => {
    sent++;
    return { id: String(sent).padStart(48, "0"), name: file.name, size: file.size };
  };
  const files = Array.from({ length: 11 }, (_, i) => ({
    name: ["demo.pdf", "clip.mp4", "空", "A <B>.docx", ".env.txt"][i] || i + ".other",
    size: i * 1500000,
  }));
  h.w.attach({ value: "", files });
  assert.equal(h.all("#attached button").length, 11);
  assert.match(h.q("#attached small").textContent, /11/);
  h.click("#attached button");
  assert.equal(h.all("#attached button").length, 10);
  await h.send("@Astra اقرأ");
  assert.equal(sent, 10);
  assert.ok(h.live[0].attachmentRoom);
  assert.equal(h.live[0].attachmentFrom, 0);
  assert.match(h.live[0].body, /clip.mp4/);
  assert.equal(h.all(".savedFiles button").length, 10);
  assert.equal(h.all("#attached button").length, 0);
  await h.send("@Astra تابع");
  assert.ok(h.live[1].attachmentFrom > 0);
  const restart = await fixture(t, { rooms: JSON.parse(JSON.stringify(h.data.rooms)) });
  assert.equal(restart.all(".savedFiles button").length, 10);
});
test("Failed file transfer restores draft and never starts a provider", async (t) => {
  const h = await fixture(t);
  h.w.sendFile = async () => {
    throw Error("transfer failed");
  };
  h.w.attach({ value: "", files: [{ name: "data.xyz", size: 333333 }] });
  await h.send("@Astra test");
  assert.equal(h.live.length, 0);
  assert.equal(h.all("#attached button").length, 1);
  assert.match(h.q("#message").value, /test/);
});

test("A failed pre-vote save never charges calls and restores the question and choices after reconnect", async (t) => {
  let drop = true;
  const h = await fixture(t, {
    handlers: {
      save: (m, s, d) => {
        if (drop) {
          drop = false;
          s.close();
          return;
        }
        d.rooms = m.rooms;
        return { rev: ++d.rev };
      },
    },
  });
  await startPoll(h, 1, "نرتب المواعيد؟", "الأحد\nالإثنين");
  assert.equal(h.live.length, 0);
  assert.ok(!h.q("#notice").hidden);
  h.click(h.btn("#notice", "استعادة الاتصال"));
  await h.settle();
  h.click(h.btn(".tools", "تصويت"));
  assert.equal(h.q("#q").value, "نرتب المواعيد؟");
  assert.equal(h.q("#kind").value, "1");
  assert.equal(h.q("#opts textarea").value, "الأحد\nالإثنين");
  h.click(h.btn("dialog", "بدء التصويت"));
  await h.settle();
  assert.equal(h.live.length, 3);
  assert.equal(h.all(".poll").length, 1);
});
test("Opening an unconfigured meeting shows actionable account state; later discovery selects available defaults", async (t) => {
  const cached = inventory().map((m) => ({ ...m, active: false }));
  let first = true;
  const h = await fixture(t, {
    models: cached,
    handlers: {
      refresh: () => {
        if (first) {
          first = false;
          return {
            models: cached,
            confirmed: {},
            errors: { Claude: { code: "auth", error: "سجّل دخولك" } },
          };
        }
        return { models: inventory(), confirmed: { Claude: true, Codex: true, Gemini: true } };
      },
    },
  });
  assert.match(h.q("#foot").textContent, /الحسابات/);
  assert.equal(h.all("#right .member").length, 0);
  h.click(h.btn("#left", "الإعدادات"));
  h.click(h.btn("nav", "الحسابات"));
  h.click(h.btn("section", "تحديث النماذج"));
  await h.settle();
  assert.equal(h.all("#right .member").length, 3);
  assert.equal(h.live.length, 0);
});
test("Manual local URLs work with no insertion shortcut, a different localhost destination is never auto-opened", async (t) => {
  const h = await fixture(t);
  assert.equal(h.q('.tools [title="إدراج رابط التطبيق"]'), null);
  await h.send("افتح http://fixture.invalid/");
  assert.equal(h.live.length, 3);
  assert.ok(h.live.every((m) => m.browser?.target === "http://fixture.invalid"));
  await h.send("افتح http://localhost:9000/");
  assert.equal(h.live.length, 3);
  assert.equal(h.q("#actionError").hidden, false);
  h.fill("#message", "ما مضمون https://example.invalid/؟");
  assert.match(h.q("#foot").textContent, /كنص فقط/);
});
test("Project approval is only emitted once and subsequent turns use the current folder setting", async (t) => {
  const decisions = [];
  const h = await fixture(t, {
    handlers: {
      live: (m, s) => {
        if (m.project) {
          s.push({
            approval: { root: "Example", path: "file.txt", line: 2, before: "a", after: "b", id: 42 },
          });
          return;
        }
        return { text: "انتهى" };
      },
      decision: (m, s) => {
        decisions.push(m);
        s.push({ decision: "تم حفظ التعديل", path: "file.txt" });
        return { text: "تم" };
      },
    },
  });
  h.click(h.btn(".tools", "ربط المشروع"));
  h.fill("#path", "C:\\Fixture");
  h.fill("#permission", "1", "change");
  h.click("#linkProject");
  await h.settle();
  await h.send("@Astra تغيير");
  const ok = h.q("#approve");
  h.click(ok);
  ok.click();
  await h.settle();
  assert.deepEqual(decisions, [{ id: 42, approve: true }]);
  assert.equal(h.data.rooms[0].audit.length, 1);
  h.click(h.btn(".tools", "إدارة المشروع · \u2068Fixture\u2069"));
  h.click(h.btn("dialog", "فصل المشروع"));
  await h.settle();
  await h.send("@Astra تأكد");
  assert.equal(h.live.at(-1).project, undefined);
});
