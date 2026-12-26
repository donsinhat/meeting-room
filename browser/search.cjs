"use strict";
const { destination } = require("./public.cjs");
// Tried in order. Both are search services for programs, so searching never meets a CAPTCHA.
// The budgets together stay well inside the host's 30 second limit for one browser action.
const services = [
  {
    name: "Parallel",
    page: "https://mcp.parallel.ai/results",
    budget: 7000,
    ...require("./parallel.cjs"),
  },
  { name: "Exa", page: "https://mcp.exa.ai/results", budget: 8500, ...require("./exa.cjs") },
];
const clean = (value) =>
  value
    .replace(/&(?:nbsp|#160|#xa0);/gi, " ")
    .replace(/&(?:quot|#34);/gi, '"')
    .replace(/&(?:apos|#0?39|#x27);/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
// Excerpts mix Markdown, tables and bits of HTML. Keep the words and drop the syntax.
const tag =
  /<\/?(?:p|u|b|i|em|strong|sup|sub|br|span|div|a|li|ul|ol|table|tr|td|th|img|h[1-6])(?:\s[^<>]*)?\/?>/gi;
const row = (line) =>
  /^\s*\|/.test(line) || line.match(/(?<!\|)\|(?!\|)/g)?.length > 2
    ? line.replace(/^[\s|]+|[\s|]+$/g, "").replace(/[ \t]*\|[\s|]*/g, " · ")
    : line;
const plain = (markdown) =>
  markdown
    .replace(tag, " ")
    .replace(/[¶▢☐]/g, " ")
    .replace(/\[\[[^[\]]{1,12}\]\]\(#[^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#\s+|[*+-]\s+|>\s?)/gm, "")
    .replace(/(^|\s)#{2,6}(?=\s)/g, "$1")
    .replace(/(^|\s)[-:|*_]{3,}(?=\s|$)/g, "$1")
    .split("\n")
    .map(row)
    .join("\n")
    .replace(/\*\*|`/g, "")
    .replace(/\\+([^\w\s])/g, "$1");
// Cut on code points so a long title or snippet never ends in half an emoji.
const cut = (value, max) => (value.length > max ? Array.from(value).slice(0, max).join("") : value);
function usable(rows) {
  const items = [],
    seen = new Set();
  for (const row of rows) {
    let url;
    try {
      url = destination(row.url).href;
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({
      url,
      title: cut(clean(String(row.title ?? "").slice(0, 600)) || new URL(url).hostname, 180),
      snippet: cut(clean(plain(String(row.snippet ?? "").slice(0, 4000))), 850),
    });
    if (items.length === 6) break;
  }
  return items;
}
function create(list = services, now = Date.now) {
  const resting = new Map();
  return async function search(query) {
    const problems = [],
      broken = [];
    for (const service of list) {
      if (resting.get(service) > now()) {
        problems.push(service.name + ": free limit reached");
        continue;
      }
      try {
        const items = usable(await service.search(query, AbortSignal.timeout(service.budget)));
        if (items.length) {
          // Another service answered, so skip the broken one for a minute instead of waiting for it again.
          for (const s of broken) resting.set(s, now() + 60000);
          return { items, name: service.name, page: service.page };
        }
        problems.push(service.name + ": no results");
      } catch (err) {
        if (err.limited) {
          const seconds = err.retryAfter > 0 ? Math.min(Math.max(err.retryAfter, 30), 600) : 120;
          resting.set(service, now() + seconds * 1000);
        } else broken.push(service);
        problems.push(service.name + ": " + (err.known ? err.message : "unreachable"));
      }
    }
    if (problems.every((p) => p.endsWith("no results")))
      throw Error("No public results. Try another query.");
    throw Error(
      "Search unavailable (" +
        problems.join(", ") +
        "). Ask the user to try later. Do not use a search engine page instead.",
    );
  };
}
// Any Arabic makes a question or title right to left, even after a leading product name.
// A long excerpt follows its main language instead.
const direction = (text, share = 0) => {
  const arabic = (text.match(/[\u0600-\u06ff]/g) || []).length;
  return arabic > share * (text.match(/[a-z]/gi) || []).length ? "rtl" : "ltr";
};
function render(query, { items, name }) {
  const escape = (s) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>${name} · Search</title>
 <style>body{background:#14161b;color:#e6ecf5;font:17px/1.55 "Segoe UI",sans-serif;max-width:1050px;margin:32px auto;padding:0 24px;overflow-wrap:anywhere}
 header{color:#9dbfff;letter-spacing:2px;font-weight:600;text-transform:uppercase}h1{font-size:26px;margin:8px 0 20px}
 article{padding:16px 0;border-top:1px solid #343a45}small{color:#9baabb}a{display:block;color:#a9caff;text-decoration:none;font-size:21px;font-weight:600}
 p{margin:5px 0;color:#c5cedb;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}</style>
 <header>${name}</header><h1 dir="${direction(query)}">${escape(query)}</h1>${items.map((i) => `<article dir="${direction(i.title)}"><small dir="ltr">${escape(new URL(i.url).hostname)}</small><a rel="noreferrer" href="${escape(i.url)}">${escape(i.title)}</a><p dir="${direction(i.snippet, 0.5)}">${escape(i.snippet)}</p></article>`).join("")}`;
}
const isPage = (url) => services.some((s) => s.page === url);
module.exports = { create, search: create(), render, isPage };
