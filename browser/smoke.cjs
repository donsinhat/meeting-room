"use strict";
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { randomBytes } = require("node:crypto");
const { publicIP, destination, challenge } = require("./public.cjs");
for (const host of [
  "127.1",
  "localhost",
  "[::1]",
  "192.168.0.1",
  "host.local",
  "user@site.com",
  "site.com:8443",
])
  assert.throws(() => destination("https://" + host));
for (const ip of ["192.168.0.1", "10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "100.64.0.1"])
  assert(!publicIP(ip));
assert(publicIP("1.1.1.1"));
assert(challenge("Verify you are human"));
function agent(token, mode) {
  const child = spawn(process.execPath, [require.resolve("./web.cjs"), "web", token, mode], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params = {}) {
    child.stdin.write(JSON.stringify({ id: ++id, method, params }) + "\n");
    const line = (await lines.next()).value;
    assert(line, "Browser exited");
    return JSON.parse(line).result;
  }
  async function tool(name, args = {}) {
    const result = await rpc("tools/call", { name: "browser_" + name, arguments: args });
    const text = result.content[0].text;
    if (result.isError) throw Error(text);
    return JSON.parse(text);
  }
  return { rpc, tool, close: () => child.stdin.end() };
}
(async () => {
  const token = () => randomBytes(16).toString("hex"),
    key = token();
  const a = agent(key, "--serve"),
    b = agent(token(), "");
  let relay;
  try {
    for (const client of [a, b]) {
      assert((await client.rpc("prepare")).tools.some((t) => t.name === "browser_search"));
      await assert.rejects(client.tool("open", { url: "https://127.0.0.1/" }), /public HTTPS/);
    }
    assert.equal((await a.rpc("preview")).state, "idle");
    relay = agent(key, "--relay");
    const [one, two] = await Promise.all([
      relay.tool("search", { query: "Official Playwright browser documentation site:playwright.dev" }),
      b.tool("open", { url: "https://example.com/" }),
    ]);
    assert.match(one.title, /^(Parallel|Exa) · Search$/);
    assert(one.controls.length > 0);
    console.log("Result links:", one.controls.length);
    console.log(one.url, one.title, two.title);
    assert.match(one.text, /playwright\.dev/i);
    if (process.env.QA_SEARCH_FRAME)
      require("fs").writeFileSync(
        process.env.QA_SEARCH_FRAME,
        Buffer.from((await a.rpc("preview")).jpeg, "base64"),
      );
    assert.match(two.title, /Example Domain/);
    assert.equal((await a.tool("inspect")).url, one.url);
    const link = one.controls.find((c) => c.href && /playwright\.dev/i.test(decodeURIComponent(c.href)));
    assert(link, "Expected a documentation result");
    const doc = await relay.tool("click", { ref: link.ref });
    console.log(doc.url, doc.title);
    assert.equal(new URL(doc.url).hostname, "playwright.dev");
    assert.equal((await b.tool("inspect")).url, two.url);
    const frame = await a.rpc("preview");
    assert.equal(frame.url, doc.url);
    assert(frame.jpeg.startsWith("/9j/") && !frame.manual);
    assert.equal((await b.rpc("preview")).url, two.url);
    assert.equal(await relay.rpc("preview"), undefined);
    assert.deepEqual(await a.rpc("actions"), ["web", "search", "inspect", "click"]);
    assert.deepEqual(await b.rpc("actions"), ["web", "open", "inspect"]);
    assert.deepEqual(await a.rpc("actions"), []);
    console.log("PASS");
  } finally {
    relay?.close();
    a.close();
    b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
