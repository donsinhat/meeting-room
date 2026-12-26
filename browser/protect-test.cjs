const assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { createInterface } = require("node:readline");
const c = spawn(process.execPath, [
  require.resolve("./web.cjs"),
  "web",
  require("node:crypto").randomBytes(16).toString("hex"),
]);
const lines = createInterface({ input: c.stdout })[Symbol.asyncIterator]();
async function ask(method, params) {
  c.stdin.write(JSON.stringify({ id: 1, method, params }) + "\n");
  return JSON.parse((await lines.next()).value).result;
}
(async () => {
  try {
    const value = "synthetic private meeting phrase 314159 about the spring launch plan";
    assert(
      (
        await ask("protect", {
          path: "fixture-notes.txt",
          data: { text: value + '\npassword = "abc12345xyz"' },
        })
      ).ok,
    );
    for (const [name, args] of [
      ["open", { url: "https://example.com/?q=" + encodeURIComponent(value) }],
      ["search", { query: value }],
      ["fill", { ref: 1, text: value }],
      ["search", { query: "token abc12345xyz" }],
    ]) {
      const r = await ask("tools/call", { name: "browser_" + name, arguments: args });
      assert(r.isError && r.content[0].text.includes("project material"));
    }
    assert.equal((await ask("preview", {})).state, "idle");
    console.log("PASS blocked copied material in URL, query, text field and password before launch");
  } finally {
    c.stdin.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
