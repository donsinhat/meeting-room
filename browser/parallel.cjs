"use strict";
const { connect, fail } = require("./mcp.cjs");
const call = connect("https://mcp.parallel.ai/mcp", "web_search");
function parseResults(text) {
  let rows;
  try {
    rows = JSON.parse(text).results;
  } catch {
    throw fail("unreadable response");
  }
  if (!Array.isArray(rows)) throw fail("unreadable response");
  return rows
    .filter((r) => typeof r?.url === "string")
    .map((r) => ({
      url: r.url,
      // Some titles carry an address or breadcrumb, such as "Page site.com https://site.com › page".
      title: String(r.title || "")
        .slice(0, 600)
        .replace(/(?:\s+\S+\.\S+)?\s+https?:\/\/\S+(?:\s+›.*)?$/su, "")
        .replace(/\s*https?:\/\/\S+(?:\s+›\s+\S+)*\s+/gu, " "),
      snippet: (Array.isArray(r.excerpts) ? r.excerpts : [])
        .filter((e) => typeof e === "string")
        .join("\n"),
    }));
}
// Arabic questions that name a product otherwise return mostly English pages.
const search = async (query, signal) => {
  const objective = /[\u0600-\u06ff]{2}/.test(query)
    ? query + "\nPrefer pages written in Arabic."
    : query;
  return parseResults(await call({ objective, search_queries: [query] }, signal));
};
module.exports = { search, parseResults };
