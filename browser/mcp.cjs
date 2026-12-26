"use strict";
// Small streamable HTTP client for public MCP search servers that need no key.
const version = "2025-06-18";
// "known" marks messages that are safe and useful to show, unlike raw network errors.
const fail = (message, details) => Object.assign(Error(message), { known: true }, details);
const isLimit = (text) => /rate.?limit|too many requests|(free|usage) limit|quota/i.test(text);
function connect(endpoint, tool) {
  let ready = false,
    session,
    seq = 0;
  async function rpc(method, params, signal) {
    const id = method.startsWith("notifications/") ? undefined : ++seq;
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    if (session) headers["mcp-session-id"] = session;
    if (method !== "initialize") headers["mcp-protocol-version"] = version;
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      redirect: "error",
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429)
        throw fail("free limit reached", {
          limited: true,
          retryAfter: Number(res.headers.get("retry-after")),
        });
      throw fail("HTTP " + res.status, { expired: res.status === 404 && !!session });
    }
    if (method === "initialize") session = res.headers.get("mcp-session-id");
    if (!id) {
      await res.body?.cancel();
      return;
    }
    const stream = res.headers.get("content-type")?.includes("text/event-stream");
    let data = "",
      size = 0;
    function unpack(frame) {
      const payload = stream
        ? frame
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5))
            .join("\n")
        : frame;
      if (!payload.trim()) return;
      const message = JSON.parse(payload);
      if (message.id !== id) return;
      if (!message.result) {
        const limited = isLimit(String(message.error?.message));
        throw fail(limited ? "free limit reached" : "request refused", { limited });
      }
      return message.result;
    }
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      data += chunk;
      size += chunk.length;
      if (size > 2000000) throw fail("result too large");
      if (stream) {
        const frames = data.split(/\r?\n\r?\n/);
        data = frames.pop();
        for (const frame of frames) {
          const result = unpack(frame);
          if (result) return result;
        }
      }
    }
    const result = unpack(data);
    if (!result) throw fail("incomplete response");
    return result;
  }
  // Returns the text of one tool call. Reconnects once if the server dropped the session.
  return async function call(args, signal) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (!ready) {
          session = undefined;
          const clientInfo = { name: "mcp-client", version: "1.0" };
          await rpc("initialize", { protocolVersion: version, capabilities: {}, clientInfo }, signal);
          await rpc("notifications/initialized", {}, signal);
          const { tools } = await rpc("tools/list", {}, signal);
          if (!tools?.some((t) => t.name === tool)) throw fail("search tool unavailable");
          ready = true;
        }
        const result = await rpc("tools/call", { name: tool, arguments: args }, signal);
        const text = (result.content || [])
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n");
        if (result.isError) {
          const limited = isLimit(text);
          throw fail(limited ? "free limit reached" : "request refused", { limited });
        }
        return text;
      } catch (err) {
        ready = false;
        if (signal?.aborted) throw fail("timed out");
        if (attempt || !err.expired) throw err;
      }
    }
  };
}
module.exports = { connect, fail, isLimit };
