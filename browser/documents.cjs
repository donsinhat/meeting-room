// A one-shot, read-only document decoder. The host gives us an already checked
// file handle, never a project path. No Office macros, external links or PDF scripts.
"use strict";
const fs = require("node:fs");
const { unzipSync, strFromU8 } = require("fflate");
const start = Number(process.argv[2] || 0);
const limit = Number(process.argv[3] || 12000);
const kind = process.argv[4];
const info = fs.fstatSync(0);
let count = 0,
  text = "",
  more = false;
function append(value) {
  for (const ch of value) {
    if (count >= start + limit) {
      more = true;
      return false;
    }
    if (count++ >= start) text += ch;
  }
  return true;
}
function entities(s) {
  return s.replace(/&(lt|gt|amp|quot|apos|#x[\da-f]+|#\d+);/gi, (_, key) =>
    key[0] === "#"
      ? String.fromCodePoint(key[1] === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1)))
      : { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[key],
  );
}
function office(bytes) {
  let unpacked = 0;
  const parts = unzipSync(bytes, {
    filter(item) {
      if (
        !/^(?:word\/(?:document|header\d+|footer\d+|footnotes|endnotes)|ppt\/slides\/slide\d+|xl\/(?:sharedStrings|worksheets\/sheet\d+)|content)\.xml$/i.test(
          item.name,
        )
      )
        return false;
      if ((unpacked += item.originalSize) > 128 * 1024 * 1024) throw Error("Compressed document");
      return true;
    },
  });
  const names = Object.keys(parts).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const xml = (name) => strFromU8(parts[name]);
  const words = (value) =>
    entities(
      value
        .replace(/<(?:w:|a:)?(?:tab|br)\b[^>]*\/?>/g, " ")
        .replace(/<\/(?:w:|a:|text:)?(?:p|tr|row|si)>/g, "\n")
        .replace(/<\/(?:w:)?(?:tc|c)>/g, "\t")
        .replace(/<[^>]*>/g, ""),
    );
  const strings = parts["xl/sharedStrings.xml"]
    ? Array.from(xml("xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g), (m) =>
        words(m[1]),
      )
    : [];
  for (const name of names) {
    if (name === "xl/sharedStrings.xml") continue;
    const data = xml(name).replace(
      /<c\b[^>]*\bt="s"[^>]*>\s*<v>(\d+)<\/v>/g,
      (_, i) => "<c>" + (strings[i] || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
    );
    if (!append(words(data).trim() + "\n")) break;
  }
}
async function pdf() {
  // The text path needs no DOM or native canvas.
  globalThis.DOMMatrix ??= class {};
  globalThis.ImageData ??= class {};
  globalThis.Path2D ??= class {};
  const { getDocument, PDFDataRangeTransport } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const read = (pos, n) => {
    const bytes = new Uint8Array(n);
    if (fs.readSync(0, bytes, 0, n, pos) !== n) throw Error("Short PDF");
    return bytes;
  };
  class Ranges extends PDFDataRangeTransport {
    requestDataRange(begin, end) {
      const data = read(begin, end - begin);
      queueMicrotask(() => this.onDataRange(begin, data));
    }
  }
  const range = new Ranges(info.size, read(0, Math.min(info.size, 65536)));
  const task = getDocument({
    range,
    length: info.size,
    disableStream: true,
    disableAutoFetch: true,
    isEvalSupported: false,
    useSystemFonts: false,
    useWorkerFetch: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  let readable = false,
    skipped = [];
  try {
    for (let i = 1; i <= doc.numPages && !more; i++) {
      const page = await doc.getPage(i);
      const lines = (await page.getTextContent()).items
        .map((t) => t.str + (t.hasEOL ? "\n" : " "))
        .join("")
        .trim();
      page.cleanup();
      if (lines) readable = true;
      else skipped.push(i);
      append("[Page " + i + "]\n" + (lines || "[No text layer]") + "\n");
    }
  } finally {
    await task.destroy();
  }
  if (!readable) throw Error("No text layer");
  return skipped;
}
(async () => {
  console.log = console.warn = () => {};
  let skipped;
  if (kind === "pdf") skipped = await pdf();
  else office(fs.readFileSync(0));
  if (!text.trim() && !start) throw Error("No readable text");
  process.stdout.write(
    JSON.stringify({
      format: kind,
      offset: start,
      text,
      ...(more ? { next: count } : { characters: count }),
      ...(skipped?.length ? { noTextPages: skipped } : {}),
    }),
  );
})().catch((e) => {
  process.stderr.write(e.name + ": " + e.message);
  process.exitCode = 1;
});
