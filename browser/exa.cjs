"use strict";
const { connect, fail, isLimit } = require("./mcp.cjs");
const call = connect("https://mcp.exa.ai/mcp", "web_search_exa");
function parseResults(text) {
  const results = [];
  for (const block of text.replace(/\r/g, "").split(/(?=^Title: [^\n]*\nURL: )/m)) {
    const match = block.match(/^Title: ([^\n]*)\nURL: (https:\/\/[^\s]+)\s*([\s\S]*)/);
    if (!match) continue;
    results.push({
      url: match[2],
      title: match[1],
      snippet: match[3]
        .replace(/^(?:Published|Author|Published Date):[^\n]*\n?/gm, "")
        .replace(/^Highlights:\s*/gm, ""),
    });
  }
  // The free limit can arrive as ordinary text instead of an HTTP error.
  if (!results.length && isLimit(text)) throw fail("free limit reached", { limited: true });
  return results;
}
const search = async (query, signal) => parseResults(await call({ query, numResults: 6 }, signal));
module.exports = { search, parseResults };
