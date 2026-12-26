"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { create, render, isPage } = require("./search.cjs");
const { connect, fail } = require("./mcp.cjs");
const parallel = require("./parallel.cjs");
const exa = require("./exa.cjs");
const row = (n) => ({ url: "https://example.com/" + n, title: "Page " + n, snippet: "Text" });
function service(name, ...answers) {
  const s = { name, page: "https://" + name + ".example/results", budget: 1000, calls: [] };
  s.search = async (query) => {
    s.calls.push(query);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return s;
}
const limit = (retryAfter) => fail("free limit reached", { limited: true, retryAfter });

test("The first service answers alone, the backup is not contacted", async () => {
  const a = service("A", [row(1)]),
    b = service("B", [row(2)]);
  const found = await create([a, b])("hello");
  assert.equal(found.name, "A");
  assert.equal(found.page, a.page);
  assert.deepEqual([a.calls, b.calls], [["hello"], []]);
});
test("Limit, outage, timeout and empty results all reach the backup with the same query", async () => {
  for (const problem of [
    limit(),
    TypeError("fetch failed"),
    fail("timed out"),
    fail("HTTP 503"),
    [],
    [{ url: "http://127.0.0.1/" }],
  ]) {
    const b = service("B", [row(2)]);
    const found = await create([service("A", problem), b])("same words");
    assert.equal(found.name, "B");
    assert.deepEqual(b.calls, ["same words"]);
  }
});
test("A limited service rests, then becomes the first choice again", async () => {
  let time = 0;
  const a = service("A", limit(45), [row(1)]),
    b = service("B", [row(2)]);
  const search = create([a, b], () => time);
  assert.equal((await search("1")).name, "B");
  time = 44000;
  assert.equal((await search("2")).name, "B");
  assert.equal(a.calls.length, 1);
  time = 46000;
  assert.equal((await search("3")).name, "A");
});
test("Retry-After is bounded and a missing value has a default", async () => {
  for (const [value, still, back] of [
    [NaN, 119, 121],
    [1, 29, 31],
    [99999, 599, 601],
  ]) {
    let time = 0;
    const a = service("A", limit(value), [row(1)]);
    const search = create([a, service("B", [row(2)])], () => time);
    await search("1");
    time = still * 1000;
    assert.equal((await search("2")).name, "B");
    time = back * 1000;
    assert.equal((await search("3")).name, "A");
  }
});
test("An outage rests only when the backup answered, an empty result never does", async () => {
  const a = service("A", TypeError("fetch failed"), [row(1)]);
  const both = create([a, service("B", TypeError("fetch failed"))], () => 0);
  await assert.rejects(both("1"));
  assert.equal((await both("2")).name, "A");
  const down = service("A", TypeError("fetch failed")),
    one = create([down, service("B", [row(2)])], () => 0);
  await one("1");
  await one("2");
  assert.equal(down.calls.length, 1);
  const empty = service("A", []),
    two = create([empty, service("B", [row(2)])], () => 0);
  await two("1");
  await two("2");
  assert.equal(empty.calls.length, 2);
});
test("When both fail the message fits, names both and never exposes raw errors", async () => {
  const long = TypeError("getaddrinfo ENOTFOUND secret-host " + "x".repeat(300));
  for (const [a, b] of [
    [limit(), long],
    [limit(), limit()],
    [fail("search tool unavailable"), fail("search tool unavailable")],
  ]) {
    const error = await create([service("Parallel", a), service("Exa", b)])("q").catch((e) => e);
    assert(error.message.length <= 180 && !error.message.includes("\n"), error.message);
    assert.match(error.message, /Parallel: .*Exa: .*Do not use a search engine page/);
    assert(!error.message.includes("secret-host"));
  }
  await assert.rejects(create([service("A", []), service("B", [])])("q"), /Try another query/);
});
test("Results are public, unique, capped at six and cut without broken characters", async () => {
  const rows = [
    row(1),
    row(1),
    { url: "https://10.0.0.1/" },
    { url: "javascript:alert(1)" },
    { url: "https://host.local/" },
  ];
  for (let i = 2; i < 12; i++) rows.push({ ...row(i), title: "", snippet: "😀".repeat(900) });
  const { items } = await create([service("A", rows)])("q");
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map((i) => i.url)).size, 6);
  assert.equal(items[1].title, "example.com");
  assert(items[1].snippet.isWellFormed() && Array.from(items[1].snippet).length === 850);
});
test("The result page escapes markup and is recognised as local", () => {
  const item = {
    url: "https://example.com/?a=1&b=2",
    title: "<img src=x>",
    snippet: "<script>alert(1)</script>",
  };
  const html = render('<b>"q"</b>', { items: [item], name: "Parallel" });
  assert(!/<script|<img|<b>/.test(html));
  assert(isPage("https://mcp.parallel.ai/results") && isPage("https://mcp.exa.ai/results"));
  assert(!isPage("https://example.com/"));
});
test("Hostile or odd rows stay fast and never break a search", async () => {
  for (const unit of [
    " ",
    "[",
    "<",
    "*",
    "|",
    "\\",
    "| ",
    "[[",
    "](",
    "![",
    "<p ",
    "#",
    " https://a.b ",
    "\n|",
    "&",
  ]) {
    const text = unit.repeat(400000 / unit.length);
    const started = performance.now();
    const rows = parallel.parseResults(
      JSON.stringify({ results: [{ url: "https://a.example/", title: text, excerpts: [text] }] }),
    );
    await create([service("A", rows)])("q");
    assert(
      performance.now() - started < 500,
      JSON.stringify(unit) + " took " + (performance.now() - started),
    );
  }
  const odd = [
    null,
    5,
    "x",
    { url: 7 },
    { url: "https://a.example/", title: 9, excerpts: 4 },
    { url: "https://b.example/", title: {}, excerpts: [null, 3] },
  ];
  const { items } = await create([
    service("A", parallel.parseResults(JSON.stringify({ results: odd }))),
  ])("q");
  assert.deepEqual(
    items.map((i) => i.url),
    ["https://a.example/", "https://b.example/"],
  );
  assert.equal(
    (await create([service("A", [{ url: "https://a.example/" }])])("q")).items[0].title,
    "a.example",
  );
});
test("Direction follows the main language even when a product name comes first", () => {
  const page = (query, title, snippet) =>
    render(query, { name: "Parallel", items: [{ url: "https://a.example/", title, snippet }] });
  const html = page(
    "iPhone 17 Pro بطارية كم ساعة؟",
    "Best phones guide",
    "Text with كلمة inside a long English sentence",
  );
  assert.match(html, /<h1 dir="rtl">/);
  assert.match(html, /<article dir="ltr">/);
  assert.match(html, /<p dir="ltr">/);
  assert.match(
    page("2026", "دليل iPhone", "نص عربي"),
    /<h1 dir="ltr">.*<article dir="rtl">.*<p dir="rtl">/s,
  );
});
test("Parallel answers become plain titles and text", () => {
  const text = JSON.stringify({
    results: [
      {
        url: "https://a.example/x",
        title: "السياحة في العلا: الحِجر a.example https://a.example › x",
        excerpts: [
          "## **عنوان**\n\n* [نص](https://a.example/y) ![صورة](https://a.example/z.png) snake_case 1\\. `code`",
          null,
        ],
      },
      { url: "https://b.example/", title: "C++ vs C# (2026) - b.example", excerpts: null },
      { title: "No address" },
    ],
  });
  const rows = parallel.parseResults(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, "السياحة في العلا: الحِجر");
  assert.match(rows[0].snippet, /عنوان/);
  assert.equal(rows[1].title, "C++ vs C# (2026) - b.example");
  assert.equal(rows[1].snippet, "");
  for (const bad of ["not json", "{}", "null", '{"results":{}}'])
    assert.throws(() => parallel.parseResults(bad), /unreadable/);
});
test("Titles lose stray addresses and excerpts lose markup from either service", async () => {
  const title = (t) =>
    parallel.parseResults(JSON.stringify({ results: [{ url: "https://a.example/", title: t }] }))[0]
      .title;
  assert.equal(title("AAA Vehicles https://ev.aaa.example How Long?"), "AAA Vehicles How Long?");
  assert.equal(title("Node.js 24 released"), "Node.js 24 released");
  for (const [raw, expected] of [
    [
      "## **عنوان**\n\n* [نص](https://a.example/y) ![صورة](https://a.example/z.png) snake_case 1\\. `code`",
      "عنوان نص snake_case 1. code",
    ],
    ["تراث ### الحِجر (مدائن صالح)", "تراث الحِجر (مدائن صالح)"],
    ["| Orbit | L2 |\n| --- | --- |\n| Mass | 6 t |", "Orbit · L2 Mass · 6 t"],
    ['<p dir="RTL">نص<sup>[3]</sup> <u>مهم</u></p>', "نص [3] مهم"],
    [
      "Vec<String> in C#, __init__, a < b > c, x | y, p || q || r",
      "Vec<String> in C#, __init__, a < b > c, x | y, p || q || r",
    ],
    ["الآتية: [[١]](#cite_note-3954f991-1)\n* قُصي", "الآتية: قُصي"],
    ["|التاريخ |النوع |\n|---|---|\n|6 فبراير 2027 |حلقي |", "التاريخ · النوع 6 فبراير 2027 · حلقي"],
    [
      "date | 25 December | | --- | --- | | Mission | 10 years |",
      "date · 25 December · Mission · 10 years",
    ],
    ["Highlights ¶ Python ▢ 80 ml", "Highlights Python 80 ml"],
    ["Tom &amp; Jerry&#39;s &quot;show&quot;", 'Tom & Jerry\'s "show"'],
  ]) {
    const { items } = await create([service("A", [{ ...row(1), snippet: raw }])])("q");
    assert.equal(items[0].snippet, expected);
  }
});
test("Exa answers drop publication metadata and report a limit sent as text", () => {
  const rows = exa.parseResults(
    "Title: Site\nURL: https://example.com/\nPublished: 2026-01-01\nAuthor: X\nHighlights:\nموقع\nTitle: B\nURL: https://b.example/\nB",
  );
  assert.deepEqual(
    rows.map((r) => [r.title, r.snippet.trim()]),
    [
      ["Site", "موقع"],
      ["B", "B"],
    ],
  );
  assert.throws(
    () => exa.parseResults("You have reached the free limit"),
    (e) => e.limited,
  );
  assert.deepEqual(exa.parseResults("nothing here"), []);
});
test("Transport: handshake once, only the query is sent, streams, limits, errors and expired sessions", async (t) => {
  const original = global.fetch,
    methods = [];
  t.after(() => (global.fetch = original));
  let expire = false,
    number = 0;
  global.fetch = async (url, { headers, body, signal }) => {
    assert.equal(url, "https://search.example/mcp");
    const { id, method, params } = JSON.parse(body);
    methods.push(method);
    assert(!headers.authorization && !headers["x-api-key"]);
    if (method === "initialize") {
      assert(!headers["mcp-session-id"]);
      return Response.json({ id, result: {} }, { headers: { "mcp-session-id": "s" + ++number } });
    }
    assert.equal(headers["mcp-session-id"], "s" + number);
    if (!id) return new Response(null, { status: 202 });
    if (method === "tools/list") return Response.json({ id, result: { tools: [{ name: "find" }] } });
    assert.deepEqual(Object.keys(params).sort(), ["arguments", "name"]);
    if (expire) {
      expire = false;
      return new Response("", { status: 404 });
    }
    const { q } = params.arguments;
    if (q === "limit") return new Response("", { status: 429, headers: { "retry-after": "50" } });
    if (q === "refused")
      return Response.json({ id, result: { isError: true, content: [{ type: "text", text: "Bad" }] } });
    if (q === "softlimit") return Response.json({ id, error: { message: "Rate limit exceeded" } });
    if (q === "slow")
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    const raw = JSON.stringify({ id, result: { content: [{ type: "text", text: "answer " + q }] } });
    return new Response(
      'event: message\ndata: {"method":"notifications/progress"}\n\ndata: ' + raw + "\n\n",
      {
        headers: { "content-type": "text/event-stream" },
      },
    );
  };
  const call = connect("https://search.example/mcp", "find");
  assert.equal(await call({ q: "a" }), "answer a");
  assert.equal(await call({ q: "b" }), "answer b");
  assert.deepEqual(methods, [
    "initialize",
    "notifications/initialized",
    "tools/list",
    "tools/call",
    "tools/call",
  ]);
  expire = true;
  assert.equal(await call({ q: "c" }), "answer c");
  assert.equal(number, 2);
  await assert.rejects(call({ q: "limit" }), (e) => e.limited && e.retryAfter === 50);
  await assert.rejects(call({ q: "softlimit" }), (e) => e.limited);
  await assert.rejects(call({ q: "refused" }), /request refused/);
  await assert.rejects(call({ q: "slow" }, AbortSignal.timeout(40)), /timed out/);
  assert.equal(await call({ q: "d" }), "answer d");
  await assert.rejects(connect("https://search.example/mcp", "gone")({ q: "a" }), /tool unavailable/);
});
