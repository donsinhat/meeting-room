// In Arabic text, neutral punctuation can move to the other end of a URL
// or reverse groups of digits. Only the editor needs direction marks. Keep
// their offsets so user-supplied characters survive edits, copy and storage.
// Parse a coordinate as one token before looking for individual decimals.
// A whole path is LTR, while adjacent Arabic directory names each retain
// their own reading direction. Never apply a directional override to names.
const tupleRun =
  /\([ \u00a0\u202f]*[+−-]?\p{Nd}+(?:[.٫]\p{Nd}+)?(?:[ \u00a0\u202f]*[,،;؛][ \u00a0\u202f]*[+−-]?\p{Nd}+(?:[.٫]\p{Nd}+)?){1,3}[ \u00a0\u202f]*\)/u;
// A separator confirms that spaces belong to a folder in an unquoted
// Windows path. Stop at whitespace after the last filename, before prose.
const fileRun =
  /(?:["“«'](?:[a-z]:[\\/]|\\\\)[^\r\n<>"“”«»'\p{Bidi_Control}]+["”»']|(?:[a-z]:[\\/]|\\\\)(?:[^\r\n\t\\/:<>?"“”«»'،؛؟\p{Bidi_Control}]+[\\/])*(?:(?:[^\s.\\/:<>?"“”«»'،؛؟\p{Bidi_Control}]+[ \u00a0]+){1,12}[^\s.\\/:<>?"“”«»'،؛؟\p{Bidi_Control}]+(?:\.[a-z][a-z0-9]{0,15})+(?![\p{L}\p{N}_])|[^\s<>"“”«»'،؛؟\p{Bidi_Control}]+))/iu;
const numericFilename =
  /(?<![\p{L}\p{N}_])\p{Nd}+(?:[._-]\p{Nd}+)*(?:\.[a-z][a-z0-9]{0,15})+(?![\p{L}\p{N}_])/iu;
const specialRun =
  /https?:\/\/[^\s<>"'،؛؟\u2066-\u2069\u200e\u200f]*[a-z\d/#=_~%+\-]|(?<![\p{L}\p{N}_])@[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?|(?<![\p{L}\p{N}_])(?:\+\p{Nd}{1,4}(?:[ \u00a0\u202f]?\(\p{Nd}{1,5}\))?(?:[ \u00a0\u202f.\-]\p{Nd}{1,6}){1,6}(?!\p{Nd}|:\p{Nd})|[+−-]\p{Nd}+(?:[.,٫٬:/‑–-]\p{Nd}+)*|\p{Nd}+(?:[./‑–-]\p{Nd}+)+|\p{Nd}+(?:[.,٫٬]\p{Nd}+)*(?=[%٪]))[%٪]?/u;
// Match the entire expression before trying any shorter decimal or ID.
// A hyphen inside a time interval belongs to both clocks, and a unit
// following a magnitude belongs to the number even with a space before it.
// Keep a partially edited end time attached while the user types or deletes.
const clockRange =
  /(?<![\p{L}\p{N}_])\p{Nd}{1,2}:\p{Nd}{0,2}(?::\p{Nd}{0,2})?[ \u00a0\u202f]*[-‑–—−→][ \u00a0\u202f]*(?:\p{Nd}{1,2}(?::\p{Nd}{0,2}(?::\p{Nd}{0,2})?)?)?(?!\p{Nd})/u;
const dimensions =
  /(?<![\p{L}\p{N}_])\p{Nd}{1,5}(?:[.٫]\p{Nd}+)?(?:[ \u00a0\u202f]?[×x][ \u00a0\u202f]?\p{Nd}{1,5}(?:[.٫]\p{Nd}+)?){1,2}(?:[ \u00a0\u202f]?(?:px|pt|cm|mm|in))?(?![\p{L}\p{N}_])/iu;
const amountRun =
  /(?<![\p{L}\p{N}_.:])(?:[+−-]?(?:[$€£¥₹][ \u00a0\u202f]?)?\p{Nd}+(?:[.,٫٬]\p{Nd}+)*[ \u00a0\u202f]?(?:[kmgtpe]?i?b(?:it|yte)?s?(?:\/s|ps)?|[mkgt]?hz|[ukcmn]?m(?:[²³]|\/s)?|[mk]?g|[km]?w(?:h)?|[mun]?s|min|hrs?|px|pt|fps|dpi|km\/h|sar|usd|eur|gbp|aed|kwd|qar|jpy|cad|inr|°[cf]|[$€£¥₹])|[$€£¥₹][ \u00a0\u202f]?[+−-]?\p{Nd}+(?:[.,٫٬]\p{Nd}+)*)(?![\p{L}\p{N}_])/iu;
const plainPath =
  /(?<![\p{L}\p{N}_.:<])(?:\.{1,2}|~)?\/(?=[\p{L}\p{N}_.~-])[^\s<>"“”«»'،؛؟\p{Bidi_Control}]*[\p{L}\p{M}\p{N}/_#=~%+\-]/u;
// A version, model name or address with numbers inside, such as v1.2.3. Only the numbers would be found
// below, and isolating a part of a word moves it in front of the rest.
const mixedRun =
  /(?<![\p{L}\p{N}_])(?=[a-z0-9_])(?=[a-z0-9_.\-/:@+~=#%&?]{0,200}[a-z])(?=[a-z0-9_.\-/:@+~=#%&?]{0,200}\d[.\-/]\d)[a-z0-9_]+(?:[.\-/:@+~=#%&?]{1,8}[a-z0-9_]+){1,60}(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_.])\d+(?:\.\d+)+x(?![\p{L}\p{N}_])/iu;
// A name and its version, such as Opus 5.6. Alone, the number would move in front of the name.
const namedVersion = new RegExp(
  "(?<![\\p{L}\\p{N}_@])@?[a-z][a-z0-9+-]*(?:[ \\u00a0][a-z][a-z0-9+-]*){0,3}[ \\u00a0](?!" +
    amountRun.source +
    ")\\p{Nd}+(?:\\.\\p{Nd}+)+(?![\\p{L}\\p{N}_%٪]|[.:/-]\\p{Nd})",
  "iu",
);
const quantity = new RegExp("^(?:" + amountRun.source + "|" + dimensions.source + ")$", "iu");
const technicalRuns = new RegExp(
  [
    fileRun,
    plainPath,
    numericFilename,
    tupleRun,
    clockRange,
    dimensions,
    amountRun,
    namedVersion,
    mixedRun,
    specialRun,
  ]
    .map((pattern) => pattern.source)
    .join("|"),
  "giu",
);
function isolatePath(token) {
  return (
    (/^["“«']?(?:[a-z]:[\\/]|\\\\)/iu.test(token) && /\p{Script=Arabic}/u.test(token)) ||
    /^(?:\.{1,2}|~)?\//u.test(token)
  );
}
// Separate a numeric filename suffix from Arabic text without changing the
// actual folder name or putting direction marks on disk or the clipboard.
const filenameSuffix = /(?<=\s)\p{Nd}+(?:\.[a-z][a-z0-9]{0,15})+(?=["”»']?$)/iu;
function pathMarkup(path) {
  return path
    .split(/([\\/])/u)
    .map((part) => {
      if (!/\p{Script=Arabic}/u.test(part)) return esc(part);
      const off = part.search(filenameSuffix);
      const name =
        off < 0
          ? esc(part)
          : esc(part.slice(0, off)) + '<span dir="ltr">' + esc(part.slice(off)) + "</span>";
      return '<span dir="ltr">' + name + "</span>";
    })
    .join("");
}

// Limit the directional override to a closed set of numeric characters. It
// must never cover arbitrary user text, an account name, or part of a link.
function numericRun(token) {
  return /^[\p{Nd}+−.,،;؛٫٬:/()٪% \u00a0\u202f‑–—→-]+$/u.test(token) || quantity.test(token);
}
const editorState = new WeakMap();
function plainPosition(markers, pos) {
  return pos - markers.filter((x) => x < pos).length;
}
function displayPosition(box, pos) {
  for (const i of editorState.get(box)?.marks || []) if (i <= pos) pos++;
  return pos;
}
// Use the language of the question after a Latin participant name.
function arabicAddress(text) {
  const trimmed = addressedText(text);
  if (!trimmed.startsWith("@")) return null;
  let found = findMention(trimmed);
  if (found.member < 0) found = findMention(trimmed, { members: info.map((_, i) => i) });
  if (found.member < 0) return null;
  const start = text.length - trimmed.length,
    end = start + found.length;
  const firstLetter = text.slice(end).match(/\p{L}/u)?.[0];
  return firstLetter && /\p{Script=Arabic}/u.test(firstLetter) ? { start, end } : null;
}
function messageMarkup(text) {
  // Keep one selectable message and literal line breaks. A heading in a
  // different language must not determine the order of subsequent lines.
  if (text.includes("\n")) {
    const lines = text.split("\n");
    const first = messageMarkup(lines.shift());
    const rest = lines.map((line) => '<bdi dir="auto">' + userMarkup(line) + "</bdi>");
    return '<bdi class="messageLines">' + [first, ...rest].join("\n") + "</bdi>";
  }
  const address = arabicAddress(text);
  if (!address) return "<bdi>" + userMarkup(text) + "</bdi>";
  const { start, end } = address;
  return (
    '<bdi dir="rtl">' +
    esc(text.slice(0, start)) +
    '<bdi dir="ltr">' +
    esc(text.slice(start, end)) +
    "</bdi>" +
    userMarkup(text.slice(end)) +
    "</bdi>"
  );
}
function readDraft(box, event) {
  const old = editorState.get(box),
    value = box.value;
  let marks = [];
  if (event && old?.marks.length) {
    // Native editing, pasting or replacing a selection can shift existing marks.
    const delta = value.length - old.value.length;
    let left = 0;
    while (left < value.length && left < box.selectionStart && value[left] === old.value[left]) left++;
    let right = value.length;
    while (
      right > left &&
      right > box.selectionStart &&
      value[right - 1] === old.value[right - 1 - delta]
    )
      right--;
    for (const i of old.marks) {
      const now = i < left ? i : i + delta;
      if ((i < left || now >= right) && value[now] === old.value[i]) marks.push(now);
    }
  }
  let raw = value;
  for (let i = marks.length - 1; i >= 0; i--) raw = raw.slice(0, marks[i]) + raw.slice(marks[i] + 1);
  if (event?.isComposing) {
    editorState.set(box, { value, marks, raw });
    return raw;
  }
  const added = [];
  let shown = /\p{Script=Arabic}/u.test(raw)
    ? raw.replace(technicalRuns, (token, at) => {
        if (isolatePath(token)) {
          const start = at + added.length;
          let result = "";
          function mark(ch) {
            added.push(start + result.length);
            result += ch;
          }
          mark("\u2066");
          const suffix = token.search(filenameSuffix);
          let offset = 0;
          for (const ch of token) {
            if (offset === suffix) mark("\u200e");
            offset += ch.length;
            result += ch;
            if (ch === "\\" || ch === "/") mark("\u200e");
          }
          mark("\u2069");
          return result;
        }
        if (numericRun(token)) {
          // Plain LTR isolation alone does not keep Arabic-Indic groups or
          // signed amounts in source order. Keep both marks editor-only.
          const start = at + added.length;
          added.push(start, start + 1 + token.length);
          return "\u202d" + token + "\u202c";
        }
        if (!/\p{Script=Arabic}/u.test(raw.slice(raw.lastIndexOf("\n", at) + 1, at))) return token;
        if (/^https?:/i.test(token)) {
          if (/[a-z\d]$/i.test(token) || raw[at + token.length] === "\u200e") return token;
          added.push(at + token.length + added.length);
          return token + "\u200e";
        }
        if (raw[at - 1] === "\u200e") return token;
        added.push(at + added.length);
        return "\u200e" + token;
      })
    : raw;
  if (box.id === "message") {
    const address = arabicAddress(raw);
    // Keep the first line RTL for an Arabic request after a Latin name.
    // A blanket RTL textarea also moves punctuation on later English lines.
    const multiline = raw.includes("\n");
    box.dir = address && !multiline ? "rtl" : "auto";
    if (address && raw[address.start - 1] !== "\u200e") {
      const prefix = multiline ? "\u200f\u200e" : "\u200e";
      shown = shown.slice(0, address.start) + prefix + shown.slice(address.start);
      for (let i = 0; i < added.length; i++) added[i] += prefix.length;
      if (multiline) added.unshift(address.start + 1);
      added.unshift(address.start);
    }
  }
  editorState.set(box, { value: shown, marks: added, raw });
  if (shown !== value) {
    const anchor = plainPosition(marks, box.selectionStart),
      end = plainPosition(marks, box.selectionEnd),
      dir = box.selectionDirection;
    box.value = shown;
    box.setSelectionRange(displayPosition(box, anchor), displayPosition(box, end), dir);
  }
  return raw;
}
let composerObserver;
function fitMessage(box) {
  if (globalThis.CSS?.supports?.("field-sizing", "content")) return;
  box.style.height = "";
  if (box.scrollHeight > box.clientHeight) box.style.height = Math.min(150, box.scrollHeight + 2) + "px";
}

function fieldText(el) {
  const state = editorState.get(el);
  return state?.value === el.value ? state.raw : el.value;
}
// A single delete must consume a character even next to one of our marks.
function skipDirectionMark(e) {
  const box = e.currentTarget,
    state = editorState.get(box);
  if (
    e.isComposing ||
    box.selectionStart !== box.selectionEnd ||
    !state?.marks.length ||
    state.value !== box.value
  )
    return;
  let pos = box.selectionStart;
  while (e.inputType === "deleteContentBackward" && state.marks.includes(pos - 1) && pos > 1) pos--;
  while (
    e.inputType === "deleteContentForward" &&
    state.marks.includes(pos) &&
    pos + 1 < box.value.length
  )
    pos++;
  if (pos !== box.selectionStart) box.setSelectionRange(pos, pos);
}
function plainClipboard(e) {
  const box = e.currentTarget,
    marks = editorState.get(box)?.marks || [],
    from = box.selectionStart,
    to = box.selectionEnd;
  if (!e.clipboardData || !marks.some((i) => i >= from && i < to)) return;
  e.preventDefault();
  e.clipboardData.setData(
    "text/plain",
    fieldText(box).slice(plainPosition(marks, from), plainPosition(marks, to)),
  );
  if (e.type === "cut" && !box.readOnly) {
    box.setRangeText("", from, to, "start");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
}
function prepareFields(container) {
  for (const field of container.querySelectorAll('input[dir="auto"],textarea[dir="auto"]')) {
    if (!editorState.has(field)) {
      const max = field.maxLength;
      field.oncopy = field.oncut = plainClipboard;
      field.addEventListener("beforeinput", skipDirectionMark);
      field.addEventListener(
        "input",
        (event) => {
          readDraft(field, event);
          if (max > 0) field.maxLength = max + editorState.get(field).marks.length;
        },
        true,
      );
      field.addEventListener("compositionend", () => readDraft(field, { isComposing: false }));
    }
    if (editorState.get(field)?.value !== field.value) readDraft(field);
  }
}

function revealCaret(box) {
  if (document.activeElement !== box || box.scrollHeight <= box.clientHeight) return;
  const pos = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
  if (pos === box.value.length) {
    box.scrollTop = box.scrollHeight;
    return;
  }
  if (pos === 0) {
    box.scrollTop = 0;
    return;
  }
  // Measure the selected line without changing native selection, focus, text, or undo history.
  const style = getComputedStyle(box),
    mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  mirror.dir = box.dir;
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    left: "0",
    top: "0",
    pointerEvents: "none",
    font: style.font,
    lineHeight: style.lineHeight,
    padding: style.padding,
    letterSpacing: style.letterSpacing,
    tabSize: style.tabSize,
    wordBreak: style.wordBreak,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    unicodeBidi: style.unicodeBidi,
    boxSizing: "border-box",
    width: box.clientWidth + "px",
  });
  mirror.textContent = box.value + "\u200b";
  document.body.appendChild(mirror);
  try {
    const range = document.createRange();
    range.setStart(mirror.firstChild, pos);
    range.collapse(true);
    const line = range.getBoundingClientRect(),
      origin = mirror.getBoundingClientRect().top;
    if (!line.height) return;
    const top = line.top - origin - 2,
      bottom = line.bottom - origin + 2;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  } finally {
    mirror.remove();
  }
}
function fitMentions() {
  const list = $("#mentions");
  if (!list || list.hidden) return;
  const available = list.parentElement.getBoundingClientRect().top - 8;
  list.style.setProperty("--available", Math.max(40, Math.floor(available)) + "px");
}
function prepareComposer(box) {
  composerObserver?.disconnect();
  if (window.ResizeObserver) {
    let width = 0;
    composerObserver = new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.target !== box) continue;
        if (e.contentRect.width !== width) {
          width = e.contentRect.width;
          fitMessage(box);
        }
        revealCaret(box);
      }
      fitMentions();
    });
    composerObserver.observe(box);
    composerObserver.observe(box.parentElement);
  }
  box.oncopy = box.oncut = plainClipboard;
  box.onbeforeinput = skipDirectionMark;
  box.onfocus = () => requestAnimationFrame(() => revealCaret(box));
  box.onblur = (e) => {
    if (!e.relatedTarget?.closest("#mentions")) hideMentions();
  };
  box.oncompositionend = () => box.oninput({ isComposing: false });
}

function literalMarkup(value) {
  const raw = String(value);
  let out = "",
    offset = 0;
  for (const token of raw.matchAll(technicalRuns)) {
    out +=
      esc(raw.slice(offset, token.index)) +
      (numericRun(token[0]) ? '<bdi dir="ltr" class="numericRun">' : '<bdi dir="ltr">') +
      (isolatePath(token[0]) ? pathMarkup(token[0]) : esc(token[0])) +
      "</bdi>";
    offset = token.index + token[0].length;
  }
  return out + esc(raw.slice(offset));
}
function userMarkup(value) {
  return String(value)
    .split("\n")
    .map((line) =>
      line.startsWith("📎 ")
        ? '📎 <bdi dir="ltr">' + esc(line.slice(3)) + "</bdi>"
        : literalMarkup(line),
    )
    .join("\n");
}
function isolateTechnicalRuns(d) {
  const walk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode())
    if (!walk.currentNode.parentElement.closest("pre, bdi, code:not([dir])"))
      nodes.push(walk.currentNode);
  for (const node of nodes) {
    let offset = 0;
    const parts = [];
    for (const match of node.data.matchAll(technicalRuns)) {
      const span = document.createElement("bdi");
      span.dir = "ltr";
      if (numericRun(match[0])) span.className = "numericRun";
      if (isolatePath(match[0])) span.innerHTML = pathMarkup(match[0]);
      else span.textContent = match[0];
      parts.push(node.data.slice(offset, match.index), span);
      offset = match.index + match[0].length;
    }
    if (offset) node.replaceWith(...parts, node.data.slice(offset));
  }
}
let followFeed = true;
function followLatest() {
  const feed = $("#feed");
  if (feed) {
    feed.scrollTop = feed.scrollHeight;
    followFeed = true;
  }
}
const markdown = window.markdownit({ html: false, breaks: true, linkify: false, typographer: false });
markdown.disable(["image"]);
// A link in a reply never opens by itself. A click shows the whole address first.
markdown.renderer.rules.link_open = (tokens, i) => {
  const href = tokens[i].attrGet("href") || "";
  return `<a class="textLink" href="${esc(href)}" title="${esc(href)}" onclick="return showLink(this)" onauxclick="return event.button !== 1 || showLink(this)">`;
};
function showLink(el) {
  let url;
  try {
    url = new URL(el.getAttribute("href"));
  } catch {}
  if (!/^https?:$/.test(url?.protocol) || document.querySelector("dialog.confirmAction[open]"))
    return false;
  const popup = document.createElement("dialog");
  popup.className = "confirmAction";
  popup.setAttribute("aria-labelledby", "linkTitle");
  popup.innerHTML = `<h3 id="linkTitle">${T("رابط من الرد", "Link in the reply")}</h3><p><bdi class="path" dir="ltr">${esc(url.href)}</bdi></p><div class="row"><button autofocus class="outline">${T("إلغاء", "Cancel")}</button><button class="outline">${T("نسخ", "Copy")}</button><button class="primary">${T("فتح في المتصفح", "Open in browser")}</button></div>`;
  document.body.appendChild(popup);
  const [cancel, copy, open] = popup.querySelectorAll("button");
  cancel.onclick = () => popup.close();
  copy.onclick = async () => {
    popup.close();
    try {
      await navigator.clipboard.writeText(url.href);
      toast(T("تم النسخ", "Copied"));
    } catch {
      toast(T("تعذّر النسخ.", "Could not copy."));
    }
  };
  open.onclick = () => {
    popup.close();
    if (window.meetingDesktop) window.ipc?.postMessage("open:" + url.href);
    else window.open(url.href, "_blank", "noopener,noreferrer");
  };
  popup.onclose = () => popup.remove();
  popup.showModal();
  return false;
}
// An Arabic sentence can start with an English name. The first letter alone would turn it around.
function proseDirection(t) {
  const ar = (t.match(/\p{Script=Arabic}/gu) || []).length;
  return ar && ar >= (t.match(/[a-z]/gi) || []).length / 3 ? "rtl" : "auto";
}
function keepProse(lines) {
  for (const line of lines)
    if (/^\P{L}*[a-z]/iu.test(line.textContent) && proseDirection(line.textContent) === "rtl")
      line.dir = "rtl";
}
function rich(text) {
  const d = document.createElement("div");
  d.innerHTML = markdown.render(String(text || ""));
  for (const el of d.querySelectorAll("p,ul,ol,h1,h2,h3,h4,h5,h6,th,td,blockquote"))
    el.dir = proseDirection(el.textContent);
  for (const node of d.querySelectorAll("pre")) {
    node.dir = "ltr";
    node.insertAdjacentHTML("afterbegin", btn(T("نسخ", "Copy"), "copyBlock(this)", "copy"));
  }
  for (const el of d.querySelectorAll(":not(pre) > code")) {
    if (/\p{Script=Arabic}/u.test(el.textContent)) el.dir = "auto";
  }
  isolateTechnicalRuns(d);
  // Keep markers on the list's leading edge. Tight Markdown lists have no
  // <p>, so isolate their inline text independently from adjacent items.
  for (const item of d.querySelectorAll("li")) {
    let span;
    for (const node of [...item.childNodes]) {
      if (
        node.nodeType === 1 &&
        node.matches("ol,ul,p,pre,blockquote,table,div,hr,h1,h2,h3,h4,h5,h6,br")
      ) {
        span = null;
        continue;
      }
      if (!span) {
        if (node.nodeType === 3 && !node.data.trim()) continue;
        span = document.createElement("bdi");
        span.dir = "auto";
        item.insertBefore(span, node);
      }
      span.append(node);
    }
    keepProse(item.querySelectorAll(":scope > bdi[dir=auto]"));
  }
  // Soft breaks in the same Markdown paragraph can switch languages.
  // Keep emphasis, links and literal newline text while giving each line
  // its own base direction. A code block always retains its original layout.
  for (const paragraph of d.querySelectorAll("p:has(> br)")) {
    const fragment = document.createDocumentFragment();
    let line;
    for (const node of [...paragraph.childNodes]) {
      if (!line || node.nodeName === "BR") {
        line = document.createElement("span");
        line.className = "replyLine";
        line.dir = "auto";
        fragment.append(line);
      }
      if (node.nodeName !== "BR") line.append(node);
    }
    keepProse(fragment.children);
    paragraph.replaceChildren(fragment);
  }
  return d.innerHTML;
}
async function copyBlock(b) {
  try {
    await navigator.clipboard.writeText(b.parentNode.querySelector("code").textContent);
    toast(T("تم النسخ", "Copied"));
  } catch {
    toast(T("حدّد النص للنسخ.", "Select the text to copy."));
  }
}
function showTime(a) {
  return p.times
    ? `<time dir="${dir()}"${a.day ? ` title="${esc(a.day)}"` : ""}>${esc(a.time || "")}${a.duration ? " · " + (a.duration / 1000).toFixed(1) + T(" ث", "s") : ""}</time>`
    : "";
}
function renderPoll(a, j) {
  const waiting = a.votes.some((v) => v.pending),
    done = a.votes.filter((v) => v.choice != null);
  const results = options(a)
    .map((name, k) => {
      const group = done.filter((v) => v.choice === k),
        percent = done.length ? Math.round((group.length * 100) / done.length) : 0;
      return `<div class="choice row" style="--w:${percent}%"><span dir="auto">${userMarkup(name)}</span><small class="grow">${group.map((v) => `<bdi>${esc(speaker(v))}</bdi>`).join(" · ")}</small><b dir="ltr">${percent}%</b></div>`;
    })
    .join("");
  const failList = a.votes
    .map((v, h) =>
      v.error
        ? `<div class="err">${esc(speaker(v))} · ${esc(message(v.error))}${r().members.includes(v.i) ? btn(T("إعادة التصويت", "Retry vote"), `retryVote(${j},${h})`, "outline guard", "", T("إعادة التصويت", "Retry vote") + " · " + nick(v.i)) : ""}</div>`
        : "",
    )
    .join("");
  const why = done
    .map((v) => `<p><b><bdi>${esc(speaker(v))}</bdi></b> · <bdi>${userMarkup(v.reason)}</bdi></p>`)
    .join("");
  return `<article class="poll" id="poll${j}"><div class="row accent">${ic("poll")}${a.blind ? T("تصويت مستقل", "Blind vote") : T("تصويت", "Poll")}<span class="grow"></span><small>${T("الأصوات", "Votes")} · ${done.length}/${a.votes.length}</small>${showTime(a)}</div><h4 dir="auto">${userMarkup(a.q)}</h4>
 ${a.ref ? `<small class="path"><bdi>${literalMarkup(a.ref)}</bdi></small>` : ""}
 ${
   waiting && a.blind
     ? `<p>${T("بانتظار انتهاء التصويت…", "Waiting for all votes…")}</p>`
     : done.length
       ? results +
         `<details><summary>${ic("chevron")}${T("أسباب التصويت", "Reasons")}</summary>${why}</details>`
       : `<p>${T("لم يصل أي صوت صالح.", "No valid votes yet.")}</p>`
 }
 ${failList}</article>`;
}
// These are host-issued events only, never translated user or model prose.
const decisionLabels = new Map([
  ["تم حفظ التعديل", ["تم حفظ التعديل", "Change saved"]],
  ["رُفض التعديل، لا تعد المحاولة.", ["رُفض التعديل.", "Change declined."]],
  [
    "تغيّر الملف منذ المعاينة. لم يُكتب شيء. اطلب معاينة جديدة.",
    [
      "تغيّر الملف بعد المعاينة. ما انحفظ التعديل. اطلب معاينة جديدة.",
      "The file changed after the preview. Nothing was saved. Request a new preview.",
    ],
  ],
  [
    "المسار خارج النطاق، محمي، أو رابط غير مسموح.",
    ["مسار غير مسموح. لم يُحفظ التعديل.", "This path is restricted. Nothing was saved."],
  ],
  ["الملف أو المجلد غير متاح.", ["الملف أو المجلد غير متاح.", "The file or folder is unavailable."]],
  ["تعذّر إنشاء ملف مؤقت", ["تعذّر إنشاء ملف مؤقت.", "Could not create a temporary file."]],
  ["تعذّر حفظ النص", ["تعذّر حفظ النص.", "Could not save the text."]],
  ["تعذّر استبدال الملف", ["تعذّر استبدال الملف.", "Could not replace the file."]],
]);
function decisionLabel(status) {
  return label(decisionLabels.get(status) || [status, programEnglish[status] || status]);
}
function decisionRow(row) {
  const [at, model, path, status] = row;
  return [at, model, path, decisionLabel(status)]
    .map((part, i) => "<bdi" + (i === 0 || i === 2 ? ' dir="ltr"' : "") + ">" + esc(part) + "</bdi>")
    .join(" · ");
}
const activityLabels = {
  attachment: ["قراءة المرفق", "Read attachment"],
  read: ["قراءة", "Read"],
  list: ["عرض", "List"],
  search: ["بحث", "Search"],
  create: ["إنشاء", "Create"],
  replace: ["تعديل", "Edit"],
  verification: ["تحقق يدوي", "Manual verification"],
  prepared: ["فتح تلقائي", "Opened automatically"],
  open: ["فتح", "Open"],
  click: ["نقر", "Click"],
  inspect: ["فحص", "Inspect"],
  screenshot: ["لقطة", "Screenshot"],
  resize: ["تغيير المقاس", "Resize"],
  key: ["لوحة المفاتيح", "Key"],
  fill: ["تعبئة", "Fill"],
  select: ["اختيار", "Select"],
  scroll: ["تمرير", "Scroll"],
  hover: ["مرور", "Hover"],
  drag: ["سحب", "Drag"],
};
function activityDetails(a) {
  const items = (a.activity || []).concat((a.actions || []).map((op) => ({ op })));
  if (!p.tools || !items.length) return "";
  const rows = items
    .map(
      (v) =>
        `<div>${esc(decisionLabel(v.status) || label(activityLabels[v.op] || v.op))} <bdi>${esc(v.path || "")}</bdi></div>`,
    )
    .join("");
  return `<details class="activity"><summary>${ic("check")}${a.actions && a.activity?.length ? T("المشروع والمتصفح", "Project and browser") : a.actions ? T("المتصفح", "Browser") : items.every((v) => v.op === "attachment") ? T("المرفقات", "Attachments") : T("المشروع", "Project")} · ${items.length} ${ic("chevron")}</summary>${rows}</details>`;
}
function content(a) {
  if (a.silent)
    return `<small>${T("راجع الردود واختار عدم الإضافة.", "Reviewed without adding a comment.")}</small>`;
  if (a.pending) {
    if (a.text && !/^\[?P(A(S(S\]?)?)?)?$/i.test(a.text.trim()))
      return `<div class="md">${rich(a.text)}</div>`;
    return `<small class="thinking">${thought()}${a.mode === "review" ? T("يراجع الردود", "Reviewing") : a.mode === "outcome" ? T("يكتب الخلاصة", "Writing the outcome") : T("يفكر", "Thinking")}</small>`;
  }
  const event = a.activity?.at(-1);
  if (event?.op === "decision" && event.status && a.text === event.path + " — " + event.status)
    return (
      '<div class="md"><bdi dir="ltr">' +
      esc(event.path) +
      "</bdi> — <bdi>" +
      esc(decisionLabel(event.status)) +
      "</bdi></div>"
    );
  return `<div class="md">${rich(a.text)}</div>`;
}
function incomplete(a) {
  if (!a.received) return "";
  const count = T("توقف بعد " + a.received + " حرفًا", "Stopped after " + a.received + " characters");
  if (!a.partial) return "<small>" + esc(count) + "</small>";
  return `<details class="partial"><summary>${ic("chevron")}${esc(count)} · ${T("عرض الجزء المكتمل فقط", "Show complete sentences only")}</summary><p class="pre" dir="auto">${literalMarkup(a.partial)}</p></details>`;
}
function entryHTML(a, j) {
  if (a.user) return `<div class="mine" id="message${j}">${savedFiles(a, j)}${showTime(a)}</div>`;
  if (a.q) return renderPoll(a, j);
  const i = a.agent;
  if (a.silent)
    return `<div class="silent"><small>${esc(speaker(a))} · ${a.mode === "talk" ? T("ما عنده إضافة", "Nothing to add") : T("راجع دون إضافة", "Reviewed without comment")}</small></div>`;
  const again =
    a.error &&
    r().members.includes(i) &&
    r().log[a.source]?.user &&
    !r()
      .log.slice(a.source + 1)
      .some((b) => b.user);
  return `<article id="entry${j}" class="agent${a.mode === "outcome" ? " outcome" : ""}" style="--c:${color(i)}"><div class="row">${face(i)}<bdi style="color:var(--c);font-weight:600">${esc(speaker(a))}</bdi><small class="cut">${a.mode === "review" ? T("مراجعة", "Review") : a.mode === "talk" ? T("نقاش · الجولة " + a.round, "Discussion · round " + a.round) : a.mode === "outcome" ? T("خلاصة النقاش", "Outcome of the discussion") : p.roles ? literalMarkup(a.role || "") : ""}</small><span class="grow"></span>${showTime(a)}${r().members.includes(i) ? icon("reply", `pick(${i})`, T("رد على ", "Reply to ") + nick(i)).replace("<button ", '<button data-reply="' + i + '" ') : ""}</div>
 <div class="response">${a.error ? `<div class="err">${esc(message(a.error))}${again ? btn(T("إعادة المحاولة", "Retry"), `retry(${j})`, "outline guard", "", T("إعادة المحاولة", "Retry") + " · " + nick(i)) : ""}</div>${incomplete(a)}` : content(a)}</div>
 <div class="activityBox">${activityDetails(a)}</div></article>`;
}
function threadEl() {
  return $("#thread");
}
function nearEnd(el) {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80;
}
const changed = new Set();
function redraw(a) {
  changed.add(a);
  if (activityFrame) return;
  activityFrame = requestAnimationFrame(() => {
    activityFrame = 0;
    const sc = $("#feed"),
      follow = nearEnd(sc);
    for (const row of changed) {
      const j = r().log.indexOf(row),
        el = $("#entry" + j);
      if (!el) continue;
      if (!row.pending) {
        el.outerHTML = entryHTML(row, j);
        continue;
      }
      el.querySelector(".response").innerHTML = content(row);
      if (row.activity?.length) el.querySelector(".activityBox").innerHTML = activityDetails(row);
    }
    changed.clear();
    if (follow) sc.scrollTop = sc.scrollHeight;
  });
}
const pageSize = 60,
  historyLimits = new WeakMap();
function earlier() {
  const feed = $("#feed"),
    before = feed.scrollHeight,
    y = feed.scrollTop;
  historyLimits.set(r(), (historyLimits.get(r()) || pageSize) + pageSize);
  render(true);
  feed.scrollTop = y + feed.scrollHeight - before;
}
function render(keep = false, force = false) {
  const t = threadEl(),
    sc = $("#feed");
  if (!t) return;
  const before = sc.scrollTop,
    follow = nearEnd(sc);
  t.className = "wrap" + (p.plain ? " plain" : "");
  const openKey = (d) => [d.closest("article")?.id, d.className].join(":");
  const opened = new Set([...t.querySelectorAll("details[open]")].map(openKey));
  const all = r().log,
    start = Math.max(0, all.length - (historyLimits.get(r()) || pageSize));
  const earlierButton = start
    ? btn(T("عرض الرسائل السابقة", "Show earlier messages") + " · " + start, "earlier()", "outline")
    : "";

  t.innerHTML = r().log.length
    ? `<div class="day">${earlierButton || T("سجل الاجتماع", "Meeting history")}</div>` +
      all
        .slice(start)
        .map((entry, i) => entryHTML(entry, i + start))
        .join("")
    : emptyMarkup();
  t.querySelectorAll("details").forEach((d) => (d.open = opened.has(openKey(d))));
  sc.scrollTop = force || !keep || follow ? sc.scrollHeight : before;
  followFeed = nearEnd(sc);
}
function emptyMarkup() {
  const start = (title, text, action = "") =>
    `<div class="empty"><div class="accent">${ic("logo")}</div><h2>${title}</h2><p class="dim">${text}</p>
 <div class="firstAction">${action}</div></div>`;
  // A new computer. Nobody can answer until one provider tool is installed.
  if (!scanning && !isolated && !info.some(availableModel))
    return start(
      T("نجهّز المشاركين أول", "Set up the participants first"),
      T(
        "ركّب أداة واحدة على الأقل، Claude Code أو Codex أو Antigravity أو Muse Code، وسجّل الدخول فيها باشتراكك. الخطوات في ملف «ابدأ هنا» بجانب البرنامج.",
        "Install at least one of Claude Code, Codex, Antigravity or Muse Code and sign in with your own plan. The steps are in the guide beside the app.",
      ),
      btn(ic("link") + T("وش الناقص؟", "See what is missing"), "settings(2)", "outline"),
    );
  const lonely = !r().members.length && !scanning;
  return start(
    T("وش ودّك تناقش؟", "What shall we discuss?"),
    lonely
      ? T("أضف مشاركًا لبدء النقاش.", "Add a participant to start the discussion.")
      : r().mode === 2
        ? T("اختر شخصًا واحدًا ليردّ عليك.", "Choose one person to reply.")
        : T(
            "اكتب للجميع أو ابدأ بـ @ لاختيار مشارك واحد",
            "Write to everyone or start with @ to choose one participant",
          ),
    lonely ? btn(ic("plus") + T("إضافة مشارك", "Add participant"), "add()", "outline guard mobile") : "",
  );
}
function showParticipants() {
  if (innerWidth <= 980) panel("right");
  else {
    $app.classList.remove("r");
    panel();
  }
  switchTab(0);
}
function go(i) {
  if (loadingFiles || saveIssue || committing) return;
  if (i === index) {
    panel();
    return;
  }
  if (rec) rec.abort();
  if (current)
    return toast(
      T(
        "أوقف الجولة أو انتظر اكتمالها قبل الانتقال.",
        "Stop or finish the current round before switching.",
      ),
    );
  closeAll();
  index = i;
  tab = 0;
  draw();
  persist();
}
function roomTitle(room) {
  return room.untitled ? T("اجتماع بلا عنوان", "Untitled meeting") : room.name;
}
function roomList() {
  const groups = new Map();
  for (const [i, a] of rooms.entries()) {
    const g = a.group || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(i);
  }
  const item = (i) =>
    `<div class="roomRow ${i === index ? "active" : ""}">${btn(ic("chat") + `<bdi class="cut">${literalMarkup(roomTitle(rooms[i]))}</bdi>`, `go(${i})`, "grow", roomTitle(rooms[i]))}${btn("···", `roomMenu(${i})`, "more", T("خيارات الاجتماع", "Meeting options") + " · " + roomTitle(rooms[i]))}</div>`;
  return [...groups.entries()]
    .map(
      ([name, items]) =>
        `<details open><summary>${ic("folder")}<bdi class="cut">${literalMarkup(name || T("اجتماعات عامة", "General meetings"))}</bdi><span class="grow"></span>${ic("chevron")}</summary><div class="tree">${items.map(item).join("")}</div></details>`,
    )
    .join("");
}

function toggleRail(id) {
  const title =
    id === "left" ? T("الاجتماعات", "Meetings") : T("المشاركون والمحضر", "People and minutes");
  return icon(id === "left" ? "panel" : "right", "panel('" + id + "')", title)
    .replace("</button>", ic(id === "left" ? "chat" : "users") + "</button>")
    .replace("<button ", '<button aria-controls="' + id + '" ');
}
function closeRail(id) {
  return btn(
    ic("x"),
    "closeDrawer('" + id + "')",
    "closeRail mobile icon",
    T("إغلاق الشريط", "Close panel"),
  );
}
function closeDrawer(id) {
  panel();
  $('main header [aria-controls="' + id + '"]')?.focus();
}
function draw() {
  applyAppearance();
  const room = r();
  const project = room.project?.path.split(/[\\/]/).pop() || T("المشروع", "Project");
  const projectAction = room.project
    ? T("إدارة المشروع", "Manage project") + " · \u2068" + project + "\u2069"
    : T("ربط المشروع", "Link project");
  $app.innerHTML = `<div id="shade" onclick="panel()"></div><aside id="left">
 <div class="logo">${ic("logo")} Meeting Room<span class="grow"></span>${closeRail("left")}</div>
 ${btn(ic("plus") + T("اجتماع جديد", "New meeting"), "newRoom()", "outline guard")}
 <div class="label">${T("المشاريع والاجتماعات", "Projects & meetings")}</div>
 ${roomList()}
 <div class="grow"></div><hr>${btn(ic("sliders") + T("الإعدادات", "Settings") + newsDot() + '<span class="grow"></span>' + (p.name ? '<bdi class="cut dim">' + literalMarkup(who()) + "</bdi>" : ""), "settings(0)", "settingsLink" + (hasNews() ? " news" : ""))}</aside>
 ${resizeMarkup("left")}${resizeMarkup("right")}
 <main><header>${toggleRail(T("right", "left"))}<h1 class="cut" dir="auto">${literalMarkup(roomTitle(room))}</h1><span class="grow"></span>
 <small id="saved" role="status" hidden></small>
 ${toggleRail(T("left", "right"))}</header>
 <div id="feed"><div class="wrap" id="thread" aria-live="off"></div></div>
 <div class="wrap composerWrap"><div id="notice" hidden role="alert"></div><div id="actionError" role="alert" hidden></div><div id="busy" hidden></div>
 <div class="composer"><div id="mentions" role="listbox" aria-label="${T("المشاركون", "Participants")}" hidden></div><div id="otherDraft" role="status" hidden></div><div id="attached"></div>
 <textarea id="message" aria-describedby="foot" aria-controls="mentions" aria-autocomplete="list" aria-haspopup="listbox" dir="auto" aria-label="${T("الرسالة", "Message")}" placeholder="${room.mode === 2 ? T("اختر مشاركًا بـ @ ثم اكتب سؤالك…", "Choose someone with @…") : T("اكتب للجميع أو ابدأ بـ @ للتوجيه…", "Message everyone or start with @…")}"></textarea>
 <div hidden id="dictation"><span id="micState"></span><span id="meter"></span><span id="elapsed"></span>${icon("x", "rec?.abort()", T("إلغاء", "Cancel"))}</div>
 <div class="tools row">
 ${
   isolated
     ? ""
     : `<input id="upload" type="file" multiple hidden onchange="attach(this)"><button id="clip" onclick="$('#upload').click()" data-i="clip" class="guard icon" title="${T("إرفاق ملفات", "Attach files")}">${ic("clip")}</button>
 ${btn(ic("folder") + `<bdi class="wide cut">${literalMarkup(project)}</bdi>`, "projectDialog()", room.project ? "accent guard" : "dim guard", projectAction, room.project ? projectAction : "")}`
 }
 ${btn(ic("poll") + '<span class="tiny">' + T("تصويت", "Poll") + "</span>", "poll()", "pollTrigger accent guard", T("تصويت", "Poll"))}
 ${icon("at", "mention()", T("توجيه سؤال", "Mention"))}
 <button id="mic" class="icon" onclick="voice()">${ic("mic")}</button><span class="grow"></span>
 ${btn('<span class="modeName">' + modes()[currentMode()] + "</span>" + ic("chevron"), "changeMode()", "modeTrigger dim guard", T("طريقة الرد", "Reply mode"))}
 <button class="primary" id="send" aria-describedby="foot" onclick="send()" title="${T("إرسال", "Send")}">${ic("up")}</button></div></div>
 <div class="foot" id="foot"></div></div></main><aside id="right"></aside>`;
  activateRails();
  const activeFeed = $("#feed");
  activeFeed.onscroll = () => {
    followFeed = nearEnd(activeFeed);
  };
  followFeed = true;
  const box = $("#message");
  box.value = room.draft;
  prepareComposer(box);
  box.oninput = (event) => {
    room.draft = readDraft(box, event);
    fitMessage(box);
    if (!event?.isComposing && !dlg.open && !rec && /^@\S*$/u.test(box.value.trimStart()))
      mention(box.value.trimStart().slice(1));
    else hideMentions();
    noteError("");
    syncControls();
  };
  box.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "End" && e.ctrlKey) requestAnimationFrame(() => revealCaret(box));
    if (!$("#mentions").hidden && ["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(e.key)) {
      e.preventDefault();
      const items = [...$("#mentions").querySelectorAll("button")];
      if (e.key === "Escape") {
        hideMentions();
        return;
      }
      if (!items.length) return;
      if (e.key === "Enter") {
        items[mentionIndex]?.click();
        return;
      }
      mentionIndex = (mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      highlightMention(items);
      items[mentionIndex].scrollIntoView({ block: "nearest" });
      return;
    }
    // A touch keyboard has no Shift+Enter. There Enter starts a new line and the button sends.
    if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) {
      e.preventDefault();
      send();
    }
  };
  render();
  side();
  box.oninput();
  fileBar();
  showSave();
  updateMic();
}
function toggleNotes() {
  if (hold()) return;
  r().notes = !r().notes;
  side();
  $(".noteSwitch").focus();
  persist();
  toast(
    r().notes
      ? T("الردود الجاية تدخل في المحضر إذا طلبته.", "New replies will be included in the minutes.")
      : T("الردود الجاية ما تدخل في المحضر.", "New replies will be left out of the minutes."),
  );
}
function switchTab(i) {
  tab = i;
  side();
  $("#right .tabs .on")?.focus();
}
// What a participant is doing about the latest question.
function memberState(i) {
  if (current?.author === i) return "thinks";
  const log = r().log,
    recent = log.slice(
      Math.max(
        0,
        log.findLastIndex((m) => m.user || m.q),
      ),
    );
  const last = recent.findLast((m) => m.agent === i || m.votes?.some((v) => v.i === i));
  const state = last?.q ? last.votes.find((v) => v.i === i) : last;
  if (!state) return "";
  if (state.pending) return "thinks";
  if (state.error?.code === "stopped") return "stopped";
  return state.error ? "failed" : "done";
}
const thought = () =>
  '<svg class="thought" viewBox="0 0 34 27" aria-hidden="true"><path d="M9.5 18.5a5.6 5.6 0 0 1-1.7-10.9A7.4 7.4 0 0 1 21 4.6a6 6 0 0 1 7.6 6.5 4 4 0 0 1-2.2 7.4z"/><circle class="puff" cx="10.5" cy="21.8" r="1.9"/><circle class="puff" cx="7.2" cy="25" r="1.2"/><circle class="tick" cx="12.6" cy="11.6" r="1.6"/><circle class="tick" cx="18" cy="11.6" r="1.6"/><circle class="tick" cx="23.4" cy="11.6" r="1.6"/></svg>';
const stateMarks = {
  thinks: [thought, "يفكر", "Thinking"],
  done: [() => ic("check"), "رد", "Replied"],
  stopped: [() => "■", "توقف", "Stopped"],
  failed: [() => "!", "ما قدر يرد", "Could not reply"],
};
// Only what changed is replaced, so a cloud keeps moving while others answer.
function showStates() {
  for (const el of document.querySelectorAll("#right [data-state]")) {
    const state = memberState(+el.dataset.state);
    if (el.dataset.is === state) continue;
    el.dataset.is = state;
    const [mark, ar, en] = stateMarks[state] || [() => "", "", ""];
    el.innerHTML = mark();
    el.title = T(ar, en);
    el.ariaLabel = T(ar, en);
    el.hidden = !state;
  }
}

function side() {
  const e = $("#right");
  if (!e) return;
  const people = T("المشاركون", "People");
  const panelTitle = T("المحضر", "Minutes");
  e.innerHTML =
    `<header>${tabs([people + ' <span class="tag">' + r().members.length + "</span>", panelTitle], tab, "switchTab")}${closeRail("right")}</header>` +
    (tab
      ? notes()
      : `<div class="stack people">${r()
          .members.map((i) => {
            const web = !isolated && info[i]?.provider !== "Muse";
            const settings = btn(
              `<span class="seat">${face(i)}<span class="state" role="img" data-state="${i}" hidden></span></span><div class="member-copy grow"><div class="member-name"><bdi>${esc(nick(i))}</bdi></div>${describe(i)}</div>${web ? "" : ic("chevron")}`,
              `member(${i})`,
              "member guard" + (info[i]?.active ? "" : " offline"),
              T("إعدادات ", "Configure ") + info[i].name,
            );
            return web ? `<div class="webMember">${settings}${eyeButton(i)}</div>` : settings;
          })
          .join("")}</div>
 ${btn(ic("plus") + T("إضافة مشارك", "Add participant"), "add()", "outline guard center")}`);
  syncControls();
}
function pollLines(poll) {
  const names = options(poll);
  const counts = names
    .map((name, i) => {
      const total = poll.votes.filter((v) => v.choice === i).length;
      return `<span><bdi>${userMarkup(name)}</bdi> <bdi dir="ltr">(${total})</bdi></span>`;
    })
    .join("");
  const votes = poll.votes
    .map((v) => {
      const selected = v.choice == null ? T("لم يصوّت", "No vote") : names[v.choice];
      const why = v.choice == null ? "" : `<div dir="auto" class="dim">${userMarkup(v.reason)}</div>`;
      return `<div class="voteLine"><bdi>${esc(speaker(v))}</bdi> · <bdi>${userMarkup(selected)}</bdi>${why}</div>`;
    })
    .join("");
  return `<div class="pollLines"><div dir="auto">${userMarkup(poll.q)}</div><div class="noteCounts">${counts}</div>${votes}</div>`;
}
function notes() {
  const room = r();
  const authors = usableWriters();
  return `<div class="notes">${btn(sw(room.notes) + T("تضمين الردود الجديدة", "Include new replies"), "toggleNotes()", "guard noteSwitch")}
 <p class="dim">${T("يستخدم التلخيص طلبًا واحدًا عند الضغط.", "A summary uses one model call when requested.")}</p>
 ${
   authors.length
     ? `<label>${T("كاتب المحضر", "Writer")}${select(authors.map(nick), authors.indexOf(writer()), "r().writer=usableWriters()[+this.value];persist()", "writer")}</label>
 ${btn(ic("doc") + (room.summary ? T("تحديث المحضر", "Refresh minutes") : T("كتابة المحضر", "Write minutes")), "summarize()", "primary guard")}`
     : `<p class="dim">${T("لا يوجد مشارك متاح لكتابة المحضر.", "No participant available to write minutes.")}</p>`
 }
 ${room.noteError ? `<p class="err">${esc(message(room.noteError))}</p>` : ""}
 ${minutesChanged(room) ? `<small>${T("توجد ردود أحدث.", "New messages since these minutes.")}</small>` : ""}
 ${sections()
   .map(
     ([heading, body, poll]) =>
       `<h4>${esc(heading)}</h4>${poll ? pollLines(poll) : `<div class="md">${rich(body)}</div>`}`,
   )
   .join("")}
 ${sections().length && !isolated ? `<hr>${btn(ic("download") + "Markdown", "download()", "outline")}${btn(ic("doc") + T("طباعة / PDF", "Print / PDF"), "printNotes()", "outline")}` : ""}
 <hr>${btn(ic("doc") + T("المقترح", "Proposal"), "proposal()", "guard outline")}</div>`;
}

let mentionIndex = 0;
function syncControls() {
  const box = $("#message"),
    room = r();
  if (!room || !box) return;
  const rawDraft = fieldText(box),
    busy = !!current,
    away = !busy && awayReason(),
    wait = hold(),
    live = $("#busy");
  showStates();
  for (const el of document.querySelectorAll("#app .guard, #writer, .roomRow button"))
    el.disabled = wait;
  if (full()) for (const el of document.querySelectorAll(".roomRow .more")) el.disabled = false;
  for (const el of document.querySelectorAll("#clip, #attached button")) el.disabled = !acceptsFiles();
  $(".settingsLink").disabled = !!rec;
  for (const el of document.querySelectorAll('.tools [onclick="mention()"],[data-reply]'))
    el.disabled = !!rec;
  syncExport();
  const nextDraft = $("#otherDraft button");
  if (nextDraft) nextDraft.disabled = busy || committing || loadingFiles || !!rec;
  $("#mic").disabled = !rec && wait;
  $("#send").disabled =
    !rec && (wait || ((!hasText(rawDraft) || bareRecipient(rawDraft)) && !room.files.length));
  $("#send").ariaLabel = $("#send").title = rec
    ? T("إنهاء الإملاء وإرسال", "Finish dictation and send")
    : T("إرسال", "Send");
  const saved = $("#saved");
  saved.hidden = !(saveIssue || isolated || persisting);
  saved.textContent = saveIssue
    ? T("تعذّر الحفظ", "Save failed")
    : isolated
      ? T("جلسة اختبار", "Test session")
      : persisting
        ? T("جارٍ الحفظ…", "Saving…")
        : "";
  live.hidden = !busy && !away;
  if (current) {
    const waiting = room.log.reduce(
      (n, a) => n + (a.pending ? 1 : 0) + (a.votes?.filter((v) => v.pending).length || 0),
      0,
    );
    const queued = [...edits.keys()]
      .map((i) => btn(T("مراجعة", "Review") + " · " + esc(nick(i)), `preview(${i})`, "outline"))
      .join("");
    live.innerHTML = `<span class="grow">${current.label}… <bdi id="seconds" dir="ltr">${stamp(Math.floor((Date.now() - current.started) / 1000))}</bdi> · ${current.discussing ? callName(current.calls) : waiting ? T(`متبقّي ${waiting}`, `${waiting} pending`) : T("طلب جارٍ", "In progress")}</span>${queued}${current.discussing ? `<button class="outline" onclick="finishDiscussion()" ${current.finish ? "disabled" : ""}>${T("عطوني الخلاصة", "Get the outcome")}</button>` : ""}${btn(T("إيقاف", "Stop"), "stop()", "outline")}`;
  } else live.textContent = away;
  const direct = resolveMention(rawDraft),
    target = direct === null ? room.members : direct >= 0 ? [direct] : [];
  const count = target.filter((i) => info[i]?.active).length;
  const review = room.review && direct === null && count > 1 && !destination(rawDraft);
  let foot = modelStatus();
  if (!foot) {
    if (isolated) foot = T("جلسة معزولة عن سجلّك وملفاتك", "Isolated from your history and files");
    else if (!room.members.length)
      foot = room.log.length ? T("أضف مشاركًا لمتابعة الحوار.", "Add a participant to continue.") : "";
    else if (!room.files.length && bareRecipient(rawDraft, direct))
      foot = T("اكتب سؤالك بعد الاسم.", "Write a question after the name.");
    else if (!hasText(rawDraft) && room.mode === 2 && !room.files.length)
      foot = T("طلب واحد للمشارك المختار", "One call to the selected participant");
    else if (direct === -1 || (direct === null && room.mode === 2))
      foot = T("اختر المشارك باستخدام @", "Choose a participant using @");
    else if (count === 0 && direct !== null)
      foot = T("المشارك المحدد غير متاح.", "The selected participant is unavailable.");
    else if (destination(rawDraft))
      foot = T(
        "جلسة منفصلة لكل مشارك · الإرسال داخلها يستهلك طلبات إضافية",
        "Isolated sessions · sending from them uses extra model calls",
      );
    else if (/https?:\/\//i.test(rawDraft))
      foot = T(
        "الرابط الخارجي يُرسل كنص فقط ولا يفتحه المشاركون.",
        "External links are shared as text only.",
      );
    else if (count === 0)
      foot = T("المشاركون المحددون غير متاحين.", "Selected participants are unavailable.");
    else {
      foot = room.project
        ? T("قد تتطلب قراءة المشروع طلبات إضافية", "Project reads may require extra calls")
        : direct !== null
          ? T("إلى ", "To ") + nick(direct)
          : review
            ? room.talk
              ? T("ردود ثم ", "Replies, then ") +
                talkName(room.talk).toLowerCase() +
                " · " +
                callName(talkCalls(count, room.talk)) +
                T(" بالكثير", " at most")
              : T(
                  "ردود ثم نقاش براحتهم · بدون حد للطلبات",
                  "Replies, then open discussion · no limit on calls",
                )
            : T("عدد الطلبات " + count, count + " model call" + (count === 1 ? "" : "s"));
    }
  }
  // A later @mention is plain text. Keep the actual recipients visible
  // even when a project or a link has its own cost hint.
  const laterMention = direct === null && /(?:^|\s)@\S/u.test(rawDraft);
  if (
    count > 0 &&
    (hasText(rawDraft) || room.files.length) &&
    (direct !== null || room.mode !== 2) &&
    direct !== -1 &&
    (room.files.length || !bareRecipient(rawDraft, direct))
  ) {
    const targetText =
      direct === null
        ? T("للجميع", "To all") + " (" + count + ")"
        : T("إلى ", "To ") + "\u2066" + nick(direct) + "\u2069";
    const url = /https?:\/\//i.test(rawDraft);
    if (laterMention) {
      const guide = T("للتوجيه ابدأ بـ @", "Start with @ to direct");
      const cost =
        url || modelStatus()
          ? foot
          : room.project
            ? T("قد تزيد طلبات المشروع", "Project reads may add calls")
            : review
              ? foot
              : "";
      foot = targetText + " · " + guide + (cost ? " · " + cost : "");
    } else if (room.project || url || modelStatus()) {
      foot = targetText + " · " + foot;
    }
  }
  const alert = $("#actionError");
  $("#foot").textContent = alert && !alert.hidden && alert.textContent === foot ? "" : foot;
}

function hideMentions() {
  const list = $("#mentions");
  if (list) list.hidden = true;
  $("#message")?.removeAttribute("aria-activedescendant");
}
function highlightMention(items) {
  items.forEach((b, n) => {
    b.classList.toggle("active", n === mentionIndex);
    b.setAttribute("aria-selected", String(n === mentionIndex));
  });
  if (items[mentionIndex]) $("#message").setAttribute("aria-activedescendant", items[mentionIndex].id);
  else hideMentions();
}

function mention(prefix = "") {
  if (rec) return;
  if (!r().members.length) {
    if (!hold()) add();
    return;
  }
  const list = $("#mentions"),
    choices = r().members.filter((i) =>
      [nick(i), ...shortNames(i)].some((n) => n.toLowerCase().startsWith(prefix.toLowerCase())),
    );
  list.hidden = !choices.length;
  mentionIndex = 0;
  list.innerHTML = choices
    .map((i, j) =>
      btn(face(i) + `<bdi class="cut">${esc(nick(i))}</bdi>`, `pick(${i})`, j === 0 ? "active" : ""),
    )
    .join("");
  const items = [...list.querySelectorAll("button")];
  items.forEach((b, n) => {
    b.setAttribute("role", "option");
    b.id = "mention-choice-" + n;
    b.tabIndex = -1;
  });
  highlightMention(items);
  list.scrollTop = 0;
  fitMentions();
  $("#message").focus();
}
function pick(i) {
  if (rec || !r().members.includes(i)) return;
  panel();
  if (dlg.open) dlg.close();
  const b = $("#message"),
    text = r().draft,
    old = findMention(text);
  const rest =
    old?.member >= 0
      ? addressedText(text).slice(old.length).trimStart()
      : text.replace(/^\s*@\S*\s*/, "");
  b.value = "@" + nick(i) + " " + rest;
  b.focus();
  b.oninput();
  hideMentions();
}
function fileBar() {
  const drafts = pendingDrafts.get(r()),
    alt = $("#otherDraft");
  alt.hidden = !drafts?.length;
  alt.innerHTML = drafts?.length
    ? btn(
        T("تبديل المسودة", "Switch draft") +
          '<bdi class="cut">' +
          esc((drafts[0].draft.trim() || drafts[0].files[0]?.name || "").slice(0, 90)) +
          "</bdi>",
        "swapDraft()",
        "outline",
        T("مسودة محفوظة مؤقتًا · لن تُرسل تلقائيًا", "Unsent draft kept temporarily · no automatic send"),
      )
    : "";
  const files = r().files;
  $("#attached").innerHTML = files.length
    ? `<small role="status">${T("المرفقات", "Files")} · ${files.length} — ${T("تُحفظ محليًا وتُشارك مع النماذج عند الإرسال.", "Saved locally and shared with models when sent.")}</small>` +
      files
        .map((f, i) =>
          btn(
            `<bdi dir="ltr" class="cut">${esc(f.name)}</bdi>` + ic("x"),
            `r().files.splice(${i},1);fileBar()`,
            "outline guard",
            T("إزالة المرفق", "Remove file"),
            T("إزالة المرفق", "Remove file") + " · " + f.name,
          ),
        )
        .join("")
    : "";
  if (saveIssue) showSave();
  else syncControls();
}
// Let WebView2 supply File objects. A drop never sends a message or opens a file.
function acceptsFiles() {
  return (
    ready &&
    !isolated &&
    !dlg.open &&
    !document.querySelector("dialog[open]") &&
    !!$("#upload") &&
    !rec &&
    !saveIssue &&
    !committing &&
    !loadingFiles &&
    !awayReason() &&
    !behind()
  );
}
function attach(control) {
  if (!acceptsFiles()) return;
  const files = Array.from(control.files);
  control.value = "";
  addFiles(files);
}
function addFiles(files) {
  if (!files.length || !acceptsFiles()) return;
  for (const file of files) r().files.push(file);
  noteError("");
  fileBar();
  $("#message")?.focus({ preventScroll: true });
}
let dropTimer,
  dropHint = null,
  dragDepth = 0;
function resetDrop() {
  clearTimeout(dropTimer);
  dropHint?.remove();
  dropHint = null;
  dragDepth = 0;
}
function draggedFiles(e) {
  return (
    e.dataTransfer &&
    (Array.from(e.dataTransfer.types || []).includes("Files") || e.dataTransfer.files?.length)
  );
}
function overFiles(e) {
  if (!draggedFiles(e)) return;
  e.preventDefault();
  const allowed = acceptsFiles();
  e.dataTransfer.dropEffect = allowed ? "copy" : "none";
  if (!allowed) {
    resetDrop();
    return;
  }
  // An external drag cancelled by the OS may end without a final dragleave.
  clearTimeout(dropTimer);
  dropTimer = setTimeout(resetDrop, 950);
  if (e.type === "dragenter") dragDepth++;
  if (!dropHint) {
    dropHint = document.createElement("div");
    dropHint.className = "fileDropHint";
    dropHint.setAttribute("role", "status");
    dropHint.innerHTML =
      ic("clip") +
      "<strong>" +
      T("أفلت الملفات لإرفاقها بالرسالة", "Drop files to attach them to your message") +
      "</strong>";
    document.body.append(dropHint);
  }
}
window.addEventListener("dragenter", overFiles, true);
window.addEventListener("dragover", overFiles, true);
window.addEventListener(
  "dragleave",
  (e) => {
    if (
      dropHint &&
      (--dragDepth <= 0 ||
        (e.relatedTarget === null &&
          (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)))
    )
      resetDrop();
  },
  true,
);
window.addEventListener("dragend", resetDrop, true);
window.addEventListener(
  "keydown",
  (e) => {
    if (dropHint && e.key === "Escape") resetDrop();
  },
  true,
);
window.addEventListener("pointerdown", resetDrop, true);
window.addEventListener("blur", resetDrop);
window.addEventListener(
  "drop",
  (e) => {
    resetDrop();
    if (!draggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!acceptsFiles()) return;
    const items = Array.from(e.dataTransfer.items || []).filter((x) => x.kind === "file");
    const files = items.length
      ? items
          .filter((x) => !x.webkitGetAsEntry?.()?.isDirectory)
          .map((x) => x.getAsFile())
          .filter(Boolean)
      : Array.from(e.dataTransfer.files);
    addFiles(files);
    if (files.length < items.length || !files.length)
      noteError(T("لإضافة مجلد استخدم زر المشروع.", "Use Project to link a folder."));
  },
  true,
);

function sendFile(job, file, index, count) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(socketURL());
    let offset = 0,
      finished = false,
      timer;
    function finish(id) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      job.cancelUpload = null;
      ws.close();
      if (id) resolve({ id, name: file.name, size: file.size });
      else
        reject(
          new Error(
            T(
              "تعذّر نقل الملف. تحقّق من المساحة والاتصال وأعد المحاولة.",
              "File transfer failed. Check disk space and connection, then retry.",
            ),
          ),
        );
    }
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(), 95000);
    };
    arm();
    job.cancelUpload = () => finish();
    ws.onclose = ws.onerror = () => finish();
    ws.onopen = () => ws.send(JSON.stringify({ op: "upload", writer: windowWriter, size: file.size }));
    ws.onmessage = async (e) => {
      try {
        if (!job.alive()) return finish();
        const ack = JSON.parse(e.data);
        if (ack.id && offset === file.size && /^[a-f0-9]{48}$/.test(ack.id)) return finish(ack.id);
        if (ack.received !== offset || offset >= file.size) return finish();
        arm();
        const pct = Math.floor((100 * offset) / file.size);
        const label =
          T("نقل الملف", "Copying file") + " " + (index + 1) + "/" + count + " · " + pct + "%";
        if (job.label !== label) {
          job.label = label;
          syncControls();
        }
        const end = Math.min(file.size, offset + 1024 * 1024);
        const bytes = await file.slice(offset, end).arrayBuffer();
        if (bytes.byteLength !== end - offset || finished || !job.alive()) return finish();
        offset = end;
        ws.send(bytes);
      } catch {
        finish();
      }
    };
  });
}

function savedFiles(a, j) {
  if (!a.uploads?.length) return messageMarkup(a.user);
  const body = a.user.split("\n").slice(0, -a.uploads.length).join("\n");
  return (
    (body ? messageMarkup(body) : "") +
    '<div class="savedFiles">' +
    a.uploads
      .map((f, k) =>
        btn(
          ic("download") + '<bdi dir="auto" class="cut">' + esc(f.name) + "</bdi>",
          "downloadFile(" + j + "," + k + ")",
          "outline",
          T("حفظ نسخة", "Save a copy"),
          T("تنزيل ", "Download ") + f.name,
        ),
      )
      .join("") +
    "</div>"
  );
}
function downloadFile(j, k) {
  const { id, name } = r().log[j].uploads[k];
  if (!/^[a-f0-9]{48}$/.test(id)) return;
  if (window.meetingDesktop && window.ipc)
    return window.ipc.postMessage(
      "save:" + JSON.stringify({ name, attachment: id, lang: T("ar", "en") }),
    );
  const link = document.createElement("a");
  link.href = "/attachments/" + id;
  link.download = name;
  link.click();
}
