const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { fixture } = require("./fixture.cjs");
const src = path.join(__dirname, "../../src");
// Text that never reaches the page as a message: parts that errors are recognised by, window titles
// that carry both languages, and a name given to an isolated test meeting.
const elsewhere = {
  "failure.rs": /contains\("[^"]*"\)/g,
  "desktop.rs": /[\s\S]*/g,
  "picker.rs": /\("Meeting Room — [^)]*\)/g,
  "browser.rs": /unwrap_or\("اجتماع جديد"\)/g,
};
test("Every message of the program has an English version, and none is left over", async (t) => {
  const h = await fixture(t);
  const english = h.w.eval("programEnglish"),
    used = new Set();
  for (const file of fs.readdirSync(src).filter((f) => f.endsWith(".rs") && !f.includes("_tests"))) {
    let code = fs.readFileSync(path.join(src, file), "utf8").split("#[cfg(test)]\nmod tests {")[0];
    if (elsewhere[file]) code = code.replace(elsewhere[file], "");
    for (const [, text] of code.matchAll(/"((?:[^"\\]|\\.)*[\u0600-\u06ff](?:[^"\\]|\\.)*)"/g))
      used.add(JSON.parse(`"${text}"`));
  }
  assert.ok(used.size > 90);
  assert.deepEqual(
    [...used].filter((s) => !english[s]),
    [],
  );
  assert.deepEqual(
    Object.keys(english).filter((s) => !used.has(s)),
    [],
  );
  assert.deepEqual(
    Object.values(english).filter((s) => /[\u0600-\u06ff]/.test(s)),
    [],
  );
});
test("Errors, saved decisions and dictation problems follow the interface language", async (t) => {
  const error = { code: "unknown", error: "الملف موجود بالفعل" };
  for (const [lang, shown, decision] of [
    [0, "الملف موجود بالفعل", "تعذّر حفظ النص."],
    [1, "The file already exists.", "Could not save the text."],
  ]) {
    const h = await fixture(t, {
      prefs: { lang },
      rooms: [{ name: "A", members: [1], log: [{ agent: 1, error, time: "" }] }],
    });
    assert.match(h.q("#thread").textContent, new RegExp(shown.replace(".", "\\.")));
    assert.equal(h.w.decisionLabel("تعذّر حفظ النص"), decision);
  }
});
test("A first visit follows the system language and a saved choice always wins", async (t) => {
  for (const [system, prefs, dir] of [
    ["ar-SA", undefined, "rtl"],
    ["en-US", undefined, "ltr"],
    ["fr-FR", undefined, "ltr"],
    ["en-US", { lang: 0 }, "rtl"],
    ["ar", { lang: 1 }, "ltr"],
  ]) {
    const h = await fixture(t, { system, prefs });
    assert.equal(h.doc.documentElement.dir, dir, system + JSON.stringify(prefs));
  }
});
test("Meetings from an older version keep Arabic, and the first start records its language", async (t) => {
  const log = [{ user: "سؤال", time: "" }],
    kept = (h) => JSON.parse(h.w.localStorage.getItem("meeting-room-ui-v3")).lang;
  for (const [rooms, prefs, dir, lang] of [
    [[{ name: "A", members: [1], log }], undefined, "rtl", 0],
    [[{ name: "A", members: [1], log: [] }], undefined, "ltr", 1],
    [[{ name: "A", members: [1], log }], { lang: 1 }, "ltr", 1],
  ]) {
    const h = await fixture(t, { system: "en-US", rooms, prefs });
    assert.equal(h.doc.documentElement.dir, dir);
    assert.equal(kept(h), lang);
  }
});
