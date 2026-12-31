const $app = $("#app"),
  dlg = $("dialog"),
  defaults = {
    lang: 0,
    theme: 0,
    accent: 0,
    font: 0,
    size: 14,
    dense: false,
    plain: false,
    wide: false,
    times: true,
    tools: true,
    roles: true,
    blind: true,
    notes: true,
    mode: 0,
    rounds: 0,
    talk: 1,
    effort: 1,
    writer: -1,
    voice: 1,
    access: 0,
    name: "",
    instructions: "",
    sounds: false,
    updates: true,
  };
const displayNameLimit = 120;
const key = "meeting-room-ui-v3",
  fresh = () => structuredClone(defaults);
let p = fresh();
// Until a language is chosen, use the one of Windows or the phone.
p.lang = /^ar\b/i.test(navigator.language || "ar") ? 0 : 1;
try {
  const raw = JSON.parse(localStorage.getItem(key) || "{}");
  const ranges = {
    lang: [0, 1],
    theme: [0, 2],
    accent: [0, 4],
    font: [0, 2],
    size: [12, 21],
    mode: [0, 2],
    rounds: [0, 1],
    talk: [0, 10],
    effort: [0, 2],
    writer: [-1, 9999],
    voice: [0, 6],
    access: [0, 1],
  };
  for (const [k, def] of Object.entries(defaults)) {
    const v = raw?.[k];
    if (typeof v !== typeof def) continue;
    if (typeof def === "number" && (!Number.isInteger(v) || v < ranges[k][0] || v > ranges[k][1]))
      continue;
    p[k] = typeof v === "string" ? v.slice(0, k === "name" ? displayNameLimit : 1800) : v;
  }
  if (p.mode === 2) p.rounds = 0;
  else if (p.rounds) p.mode = 0;
  p.blind = p.mode !== 1;
} catch {}
let T = (ar, en) => (p.lang ? en : ar),
  dir = () => T("rtl", "ltr"),
  ic = svg,
  seq = 0,
  index = 0,
  tab = 0,
  page = 0,
  timer;
const colors = [
  ["#96baff", "#c4adff", "#7ad5bc", "#ffb187", "#f4a6c5"],
  ["#265fc5", "#7346bf", "#0d6c55", "#9d4417", "#ae396e"],
];
const light = () =>
  p.theme === 1 || (p.theme === 2 && matchMedia("(prefers-color-scheme: light)").matches);
const label = (v) => (Array.isArray(v) ? T(...v) : v);
const btn = (text, fn, cl = "", title = "", accessibleName = "") => {
  const pressed = text.includes('class="switch ')
    ? text.includes('class="switch yes"')
    : cl === "on" || fn.startsWith("switchTab(")
      ? cl === "on"
      : null;
  const accessible = accessibleName
    ? ` aria-label="${esc(accessibleName)}"`
    : cl === "more" || text.includes('class="switch ') || cl === "modeTrigger dim guard"
      ? ` aria-label="${esc(cl === "modeTrigger dim guard" ? title + " · " + modes()[currentMode()] : title)}"`
      : "";
  return `<button${accessible} class="${cl}" onclick="${fn}" title="${esc(title)}"${pressed !== null ? ' aria-pressed="' + pressed + '"' : ""}>${text}</button>`;
};
const icon = (k, fn, title) =>
  btn(ic(k), fn, "icon", title).replace("<button ", '<button aria-label="' + esc(title) + '" ');
const sw = (v) => `<span class="switch ${v ? "yes" : ""}"></span>`;
const tabs = (arr, n, fn) =>
  `<div class="tabs">${arr.map((a, i) => btn(a, `${fn}(${i})`, i === n ? "on" : "")).join("")}</div>`;
const effort = () => T(["منخفض", "متوسط", "عالٍ"], ["Low", "Medium", "High"]);
const modes = () =>
  T(
    ["آراء مستقلة", "بالتناوب", "توجيه مباشر", "ردود ثم نقاش"],
    ["Independent", "Take turns", "Direct only", "Replies, then discussion"],
  );
const currentMode = () => (r().review && r().mode !== 2 ? 3 : r().mode);
const modeHint = () =>
  T(
    [
      "كل مشارك يرد دون ما يشوف إجابات الباقين على سؤالك.",
      "يردّون واحدًا بعد الآخر. كل مشارك يشوف الردود اللي سبقته.",
      "اختر اسمًا بعلامة @ ليردّ وحده.",
      "يردّون أولًا، ثم يناقشون ردود بعض. أنت تحدد طول النقاش.",
    ],
    [
      "Everyone answers before reading the other replies.",
      "Each participant sees earlier replies before answering.",
      "Pick one participant with @. Only they reply.",
      "Everyone answers, then they discuss the replies. You choose for how long.",
    ],
  );
// How long they discuss: 1 is one review of the replies, 0 goes on until nobody has anything to add.
const talkSteps = 11;
const talkName = (n) =>
  !n
    ? T("براحتهم لين يخلصون", "Until they are done")
    : n === 1
      ? T("مراجعة وحدة", "One review")
      : T(n === 2 ? "جولتين نقاش" : n + " جولات نقاش", n + " rounds of discussion");
const callName = (n) =>
  T(
    n === 1 ? "طلب واحد" : n === 2 ? "طلبين" : n < 11 ? n + " طلبات" : n + " طلبًا",
    n + (n === 1 ? " call" : " calls"),
  );
// Replies, the rounds after them, and one outcome at the end of a discussion.
const talkCalls = (people, n) => (n === 1 ? people * 2 : people * (n + 1) + 1);
const talkHint = (n) =>
  !n
    ? T(
        "بدون حد للطلبات. يتكلمون بالدور لين ما يبقى عند أحد إضافة، ثم تجيك الخلاصة. تقدر توقفهم أو تطلب الخلاصة في أي وقت.",
        "No limit on calls. They speak in turn until nobody has anything to add, then you get the outcome. You can stop them or ask for the outcome at any time.",
      )
    : n === 1
      ? T(
          "كل واحد يعلّق على ردود الباقين مرة، إذا عنده إضافة.",
          "Each one comments on the other replies once, if there is something to add.",
        )
      : T(
          "يتكلمون بالدور، وكل واحد يسمع اللي قبله. يوقفون قبل إذا خلص الكلام، ثم تجيك الخلاصة.",
          "They speak in turn and hear what was said before. They stop early if nothing is left to say, then you get the outcome.",
        );
const talkSlider = (n, action) =>
  `<div class="talk"><b id="talkName" aria-live="polite">${talkName(n)}</b><input type="range" min="1" max="${talkSteps}" value="${n || talkSteps}" aria-label="${T("طول النقاش", "Length of the discussion")}" aria-valuetext="${talkName(n)}" oninput="showTalk(this)" onchange="${action}"><div class="between"><small>${T("مراجعة وحدة", "One review")}</small><small>${T("براحتهم", "No limit")}</small></div><small id="talkHint">${talkHint(n)}</small></div>`;
const talkValue = (el) => (+el.value === talkSteps ? 0 : +el.value);
function showTalk(el) {
  const n = talkValue(el);
  $("#talkName").textContent = talkName(n);
  $("#talkHint").textContent = talkHint(n);
  el.setAttribute("aria-valuetext", talkName(n));
}
// Kept by reference. A dialog that is drawn again would otherwise take the message box with it.
let toastBox;
const toastNode = () => (toastBox ||= $("#toast"));
function toast(t, kind = "") {
  let e = toastNode();
  // Back from a dialog that is closed or gone, see downloaded().
  if (e.parentNode !== document.body) document.body.append(e);
  e.hidden = false;
  e.dataset.kind = kind;
  e.textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => (e.hidden = true), 2400);
}
// The desktop window reports every finished export.
function downloaded(name) {
  if (!name)
    return toast(T("ما انحفظ الملف. جرّب مكان ثاني.", "The file was not saved. Try another place."));
  // The date and the ending stay in one piece after an Arabic title.
  const tail = name.search(/\d{4}-\d\d-\d\d[^\p{L}]*\.\w+$/u);
  const label =
    tail < 0 ? esc(name) : esc(name.slice(0, tail)) + `<bdi dir="ltr">${esc(name.slice(tail))}</bdi>`;
  toast("", "saved");
  const e = toastNode();
  // A message behind an open dialog could be read but not pressed.
  const front = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (front) front.append(e);
  e.innerHTML = `<span>${T("انحفظ الملف", "File saved")}<bdi>${label}</bdi></span>${btn(T("افتح المجلد", "Open folder"), "showDownload()")}`;
  clearTimeout(timer);
  timer = setTimeout(() => (e.hidden = true), 9000);
}
function showDownload() {
  toastNode().hidden = true;
  window.ipc?.postMessage("reveal");
}
function applyAppearance() {
  let el = document.documentElement;
  el.lang = T("ar", "en");
  el.dir = dir();
  el.className = light() ? "light" : "";
  for (const [k, v] of Object.entries({
    dir: dir(),
    ac: colors[+light()][p.accent],
    size: p.size + "px",
    gap: p.dense ? "7px" : "13px",
    max: p.wide ? "1100px" : "798px",
    font: ["'IBM Plex Sans Arabic'", "'Segoe UI'", "Arial"][p.font],
  }))
    el.style.setProperty("--" + k, v);
  // The phone's status bar takes the colour of the header under it.
  $('meta[name="theme-color"]').content = light() ? "#ffffff" : "#151619";
}

function panel(id) {
  const mobile = innerWidth <= 980;
  if (!mobile && id) $app.classList.toggle(id === "left" ? "l" : "r");
  for (const a of document.querySelectorAll("aside")) {
    a.classList.toggle("open", mobile && a.id === id);
    const btn = $('main header [aria-controls="' + a.id + '"]');
    if (btn)
      btn.setAttribute(
        "aria-expanded",
        mobile ? a.id === id : !$app.classList.contains(a.id === "left" ? "l" : "r"),
      );
  }
  const main = $("main");
  if (main) main.inert = mobile && !!id;
  fitRails();
  if (mobile && id) $("#" + id + " .closeRail")?.focus();
}
const widths = { left: 0, right: 0 };
try {
  const saved = JSON.parse(localStorage.getItem("meeting-room-rails") || "{}");
  for (const k of ["left", "right"]) if (Number.isFinite(saved[k])) widths[k] = saved[k];
} catch {}
function railMetrics() {
  const win = innerWidth;
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  const maxLeft = Math.min(470, Math.floor(win * 0.34)),
    maxRight = Math.min(500, Math.floor(win * 0.35));
  const L = clamp(widths.left || Math.round(win * 0.18), 188, maxLeft);
  const R = clamp(widths.right || Math.round(win * 0.195), 208, maxRight);
  const left = $app.classList.contains("l") ? 0 : L,
    right = $app.classList.contains("r") ? 0 : R;
  return {
    left,
    right,
    maxLeft: Math.min(maxLeft, win - 470 - right),
    maxRight: Math.min(maxRight, win - 470 - left),
  };
}
function fitRails() {
  if (innerWidth <= 980) return;
  const bounds = railMetrics();
  let l = bounds.left,
    h = bounds.right;
  if (l + h > innerWidth - 470) {
    l = Math.min(l, Math.max(188, innerWidth - 470 - h));
    h = Math.min(h, innerWidth - 470 - l);
  }
  for (const [id, v, max, min] of [
    ["left", l, Math.min(470, Math.floor(innerWidth * 0.34), innerWidth - 470 - h), 188],
    ["right", h, Math.min(500, Math.floor(innerWidth * 0.35), innerWidth - 470 - l), 208],
  ]) {
    $app.style.setProperty("--" + id + "Width", v + "px");
    const el = $("#resize-" + id);
    if (!el) continue;
    el.hidden = !v;
    el.setAttribute("aria-valuenow", v);
    el.setAttribute("aria-valuemax", max);
    el.setAttribute("aria-valuemin", min);
  }
}
function resizeMarkup(id) {
  const title =
    id === "left"
      ? T("عرض شريط الاجتماعات", "Meetings panel width")
      : T("عرض شريط المشاركين", "Participants panel width");
  return `<div id="resize-${id}" class="grip" dir="ltr" role="separator" aria-label="${title}" aria-controls="${id}" aria-orientation="vertical" tabindex="0" title="${T("اسحب لتغيير العرض، أو انقر مرتين لاستعادته", "Drag to resize, double-click to reset")}"></div>`;
}
function activateRails() {
  // A redraw during a drag takes the handle away before it can let go.
  $app.classList.remove("sizing");
  for (const id of ["left", "right"]) {
    const el = $("#resize-" + id),
      sign = id === "left" ? 1 : -1;
    if (!el) continue;
    const value = () => Number(el.getAttribute("aria-valuenow"));
    const change = (n) => {
      widths[id] = Math.round(
        Math.min(+el.getAttribute("aria-valuemax"), Math.max(+el.getAttribute("aria-valuemin"), n)),
      );
      fitRails();
    };
    const save = () => {
      syncDesktopPrefs();
      try {
        localStorage.setItem("meeting-room-rails", JSON.stringify(widths));
      } catch {}
    };
    const reset = () => {
      widths[id] = 0;
      fitRails();
      save();
    };
    el.ondblclick = reset;
    el.onkeydown = (e) => {
      if (!["ArrowRight", "ArrowLeft", "Home", "End", "Enter"].includes(e.key)) return;
      e.preventDefault();
      if (e.key === "Enter") return reset();
      change(
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? 999
            : value() + (e.key === "ArrowRight" ? 1 : -1) * sign * (e.shiftKey ? 32 : 8),
      );
      save();
    };
    el.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      const start = e.clientX,
        prev = value();
      el.setPointerCapture(e.pointerId);
      $app.classList.add("sizing");
      el.onpointermove = (ev) => {
        if (ev.pointerId === e.pointerId) change(prev + sign * (ev.clientX - start));
      };
      el.onlostpointercapture = () => {
        el.onpointermove = null;
        $app.classList.remove("sizing");
        save();
      };
    };
  }
  panel();
}

// At a breakpoint the focused control can be removed from layout before resize fires.
let lastFocus;
document.addEventListener("focusin", (e) => {
  lastFocus = e.target;
});
function followResponsiveFocus() {
  const source = document.activeElement === document.body ? lastFocus : document.activeElement;
  if (!source?.isConnected || source.getClientRects().length) return;
  let target;
  if (dlg.open) {
    if (source.closest(".settings nav")) target = $("#sectionPicker");
    else if (source.id === "sectionPicker") target = $(".settings nav .active");
  } else {
    const id =
      source.closest("aside")?.id ||
      (source.matches(".grip") ? source.getAttribute("aria-controls") : null);
    if (id) target = $('main header [aria-controls="' + id + '"]');
  }
  if (target?.getClientRects().length) target.focus({ preventScroll: true });
}

window.addEventListener("resize", () => {
  if (ready) {
    const stick = followFeed;
    if (innerWidth > 980 || !$("aside.open")) panel();
    followResponsiveFocus();
    if (stick) followLatest();
    fitMentions();
  }
});
function syncDesktopPrefs() {
  if (window.meetingDesktop && !isolated)
    window.ipc?.postMessage("preferences:" + JSON.stringify({ ui: p, rails: widths }));
}
function savePrefs() {
  syncDesktopPrefs();
  try {
    localStorage.setItem(key, JSON.stringify(p));
  } catch {
    toast(
      T(
        "تفضيلات هذه الجلسة فقط. تحقّق من تخزين المتصفح.",
        "Preferences are temporary. Check browser storage.",
      ),
    );
  }
}

const providerNames = {
  Claude: "Claude Code",
  Codex: "OpenAI Codex",
  Gemini: "Antigravity",
  Muse: "Muse Code",
};
let rooms = [],
  info = [],
  confirmed = {},
  catalogErrors = {},
  scanning = false,
  isolated = false,
  appVersion = "",
  phone = null,
  // What the computer has. Assumed complete until it says otherwise.
  host = { node: true, dictation: true },
  ready = false,
  rev = 0,
  queued = false,
  persisting = null,
  saveIssue = null,
  current = null,
  activityFrame = 0,
  loadingFiles = false,
  committing = false,
  rec = null;
const r = () => rooms[index],
  who = () => meaningful(p.name) || T("أنت", "You"),
  clock = () => new Date().toTimeString().slice(0, 5);
const role = (i) => r().roles[i] || "";
const modelName = (i) =>
  info[i]?.provider === "Claude" && info[i].id === "default"
    ? T("اختيار Claude Code التلقائي", "Claude Code auto-select")
    : info[i]?.name || "#" + (i + 1);
function nick(i) {
  const n = modelName(i);
  if (!info.some((m, j) => j !== i && modelName(j).toLowerCase() === n.toLowerCase())) return n;
  return `${n} · ${providerNames[info[i].provider]}`;
}
// A reply, a vote and minutes keep the name their author had then. The same place in the list can hold
// a newer model later.
const speaker = (a) => a.name || nick(a.agent ?? a.i ?? a.writer);
// "@Opus" and "@Astra" find "Opus 5.6" and "GPT-6.3-Astra".
function shortNames(i) {
  const words = modelName(i)
    .split(/[\s-]+/)
    .filter((w) => w && !/^v?\d[\d.]*$/i.test(w));
  const names = [words.join(" "), words.at(-1) || ""].filter(Boolean);
  return [...new Set(names)].flatMap((n) => [n, `${n} · ${providerNames[info[i]?.provider]}`]);
}
const modelProvider = (i) => providerNames[info[i]?.provider] || "—";
const branch = (i) =>
  info[i]?.provider === "Gemini" && info[i].id.startsWith("claude-") ? "Claude" : info[i]?.provider;
const color = (i) => colors[+light()][{ Claude: 3, Codex: 2, Gemini: 0 }[branch(i)] ?? 1];
const face = (i) =>
  `<div class="face" style="color:${color(i)}">${(brands[branch(i)] || ic("cube")).replaceAll("lobe-icons-", "mr" + ++seq)}</div>`;
const defaultMembers = () => [1, 2, 4].filter((i) => info[i]?.active);
function blank(name, members = [], group = "") {
  return {
    id: crypto.randomUUID(),
    name,
    members: members.slice(),
    log: [],
    draft: "",
    group,
    blind: p.blind,
    notes: p.notes,
    efforts: {},
    roles: {},
    mode: p.mode,
    review: !!p.rounds,
    talk: p.talk,
    files: [],
    audit: [],
    context: "",
    writer: p.writer,
    defaultEffort: p.effort,
  };
}
function interrupted(a, problem) {
  a.pending = false;
  a.error = problem;
  if (a.text) {
    const text = a.text.trim();
    // Keep only complete prose, collapsed and never re-injected into later prompts.
    if (text.length >= 18 && !/[<>{}\x60]|\[PASS\]|(?:tool_call|call_mcp_tool|rawInput)/i.test(text)) {
      const match = text.match(/^[\s\S]*[.؟!?。](?=\s|$)/u);
      if (match) a.partial = match[0].slice(-1200);
    }
    a.received = text.length;
    delete a.text;
  }
}
function normalize(a) {
  if (!a || !Array.isArray(a.members) || typeof a.name !== "string")
    throw Error(T("سجل الاجتماع غير صالح.", "Invalid meeting history."));
  const room = { ...blank(a.name), ...a, files: [], draft: "" };
  const corrupt = T(
    "بعض بيانات الاجتماع غير صالحة. لم يُعدّل السجل.",
    "The meeting data is invalid. Nothing was overwritten.",
  );
  if (
    a.members.some((i) => !Number.isInteger(i) || !info[i]) ||
    !Array.isArray(room.audit) ||
    typeof room.context !== "string" ||
    !room.efforts ||
    !room.roles
  )
    throw Error(corrupt);
  if (a.log != null && !Array.isArray(a.log)) throw Error(corrupt);
  if (![0, 1, 2].includes(room.mode)) room.mode = 0;
  if (room.review && room.mode !== 2) room.mode = 0;
  // Meetings from before the discussion had one review.
  if (!Number.isInteger(a.talk) || a.talk < 0 || a.talk > 10) room.talk = 1;
  if (room.mode === 2) room.review = false;
  room.blind = room.mode !== 1;
  room.members = [...new Set(room.members.filter((i) => Number.isInteger(i) && info[i]))];
  if (!Array.isArray(a.log))
    room.log = (a.msgs || []).map(([i, t, time, _, actions]) =>
      i < 0 ? { user: t, time } : { agent: i, text: t, time, actions },
    );
  delete room.msgs;
  for (const entry of room.log) {
    if (!entry || typeof entry !== "object" || (entry.q && !Array.isArray(entry.votes)))
      throw Error(corrupt);
    if (entry.pending) {
      interrupted(entry, issue("stopped", "توقفت الجلسة قبل اكتمال الرد."));
    } else if (
      Number.isInteger(entry.agent) &&
      !entry.error &&
      !entry.silent &&
      typeof entry.text === "string" &&
      !hasText(entry.text)
    ) {
      interrupted(entry, issue("empty", "انتهى الطلب دون نص."));
    }
    if (entry.q)
      for (const vote of entry.votes || [])
        if (vote.pending) {
          vote.pending = false;
          vote.error = { code: "stopped", error: "توقفت الجلسة." };
        }
  }
  return room;
}
function level(i, room = r()) {
  const levels = info[i]?.levels || [],
    want = (room.efforts[i] || ["low", "medium", "high"][room.defaultEffort] || "medium").toLowerCase();
  return levels.includes(want) ? want : levels.includes("medium") ? "medium" : levels[0] || "";
}

function levelName(v) {
  const names = {
    none: ["بدون", "None"],
    minimal: ["أدنى", "Minimal"],
    low: ["منخفض", "Low"],
    medium: ["متوسط", "Medium"],
    high: ["عالٍ", "High"],
    xhigh: ["عالٍ جدًا", "Very high"],
    max: ["أقصى", "Max"],
    ultra: ["فائق", "Ultra"],
    persistent: ["مستمر", "Persistent"],
  };
  return label(names[v] || v);
}
function describe(i) {
  const model = info[i];
  const state = !model?.active
    ? T("غير متاح", "Unavailable")
    : catalogErrors[model.provider]
      ? T("لم يتحدّث", "Cached")
      : (p.roles && role(i)) || levelName(level(i));
  return `<small class="member-meta"><bdi dir="ltr">${esc(modelProvider(i))}</bdi>${state ? `<span class="member-level"><bdi>${literalMarkup(state)}</bdi></span>` : ""}</small>`;
}
// Validate visible content separately from its stored form. Keep joins, emoji and bidi marks in real text.
function hasText(value) {
  return (
    typeof value === "string" &&
    /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]/u.test(value)
  );
}
function meaningful(value) {
  return hasText(value) ? value.trim() : "";
}
function addressedText(value) {
  return value.replace(/^[\s\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]+/u, "");
}
// Who a message starts with, and how long the written name is. Null without @, member -1 if nobody or
// more than one participant fits.
function findMention(text, room = r()) {
  const trimmed = addressedText(text);
  if (!trimmed.startsWith("@")) return null;
  const lower = trimmed.slice(1).toLowerCase();
  const written = (names) =>
    Math.max(
      0,
      ...names
        .filter(
          (n) =>
            lower.startsWith(n.toLowerCase()) &&
            (!lower[n.length] || /[\s،؛:!?؟,]/u.test(lower[n.length])),
        )
        .map((n) => n.length),
    );
  for (const names of [(i) => [nick(i)], shortNames]) {
    const found = room.members.map((i) => [i, written(names(i))]).filter(([, n]) => n);
    const longest = Math.max(...found.map(([, n]) => n));
    const best = found.filter(([, n]) => n === longest);
    if (best.length === 1) return { member: best[0][0], length: longest + 1 };
    if (best.length) break;
  }
  return { member: -1, length: 0 };
}
function resolveMention(text, room) {
  return findMention(text, room)?.member ?? null;
}
const errorLabels = {
  quota:
    "The provider reported an account usage limit. Check your allowance or choose another participant.",
  rate: "Provider rate limit. Wait before retrying.",
  auth: "Sign in to the provider CLI, then refresh models.",
  install: "Not installed on this computer.",
  start: "Could not start the provider CLI.",
  exit: "The CLI stopped. The next request opens a new session.",
  browser_timeout: "The local meeting page took too long to load.",
  browser_install: "No compatible Chrome or Edge installation was found.",
  browser_session: "The isolated meeting did not load.",
  tool: "A tool step failed. Retry with a narrower request.",
  browser: "Could not open the local Meeting Room tab. Check Chrome, Node and the destination.",
  browser_permission: "The requested tool could not be verified for this browser session.",
  project_path: "Choose a specific local project folder using an absolute path.",
  project_missing: "The file or folder is unavailable.",
  picker: "Could not open the Windows folder picker. Paste the folder path instead.",
  picker_open: "A folder picker is already open.",
  project_denied: "The path is outside the permitted scope or protected.",
  key: "Check your voice API key and access.",
  catalog: "No usable model list was returned.",
  model: "This model is unavailable. Refresh models or choose another one.",
  effort: "Unsupported effort. Change it on the participant card.",
  context: "The context is too large. Shorten the references or start another meeting.",
  truncated: "The answer was cut short. Ask for a shorter response.",
  refused: "Request denied by the provider.",
  cancelled: "Cancelled.",
  stopped: "Interrupted before completion.",
  network: "Connection interrupted. Check your connection and retry.",
  busy: "The provider is busy. Retry later.",
  timeout: "The request timed out.",
  empty: "The provider returned no answer.",
  project_format: "The project request was unclear. No ambiguous action was applied.",
  project_steps: "This request used 12 project steps. Narrow the scope.",
  conflict: "Another tab changed this history. Export unsaved changes before reloading.",
  size: "The meeting history is full. Export your copy, then delete an old meeting from its options.",
  save: "The meeting was not saved.",
  unknown: "The provider did not specify why it stopped.",
  vote: "No valid vote was returned.",
  pass: "No answer from this participant.",
  disconnected: "The connection closed. Check that Meeting Room is running on the computer.",
  computer: "This step is only available on the computer.",
  missing: "No browser interaction was confirmed.",
  format: "The response format was invalid. Try this participant again.",
};
function message(x) {
  return p.lang && (programEnglish[x.error] || errorLabels[x.code])
    ? programEnglish[x.error] || errorLabels[x.code]
    : x.error || x.message || T("خطأ غير متوقع", "Unexpected error");
}
const issue = (code, error) => ({ code, error });
function fail(e) {
  return issue(e.code || "local", e.error || e.message || String(e));
}
// Unique for this page, never persisted. A second window must not take over
// a live request just because the last committed snapshot says "pending".
const windowWriter = crypto.randomUUID();
// Only the phone uses https. Its sockets carry this page's id so they can be closed together.
const socketURL = () =>
  location.protocol === "https:"
    ? `wss://${location.host}/ws?page=${windowWriter}`
    : `ws://${location.host}/ws`;
function request(data, ms = 45000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(socketURL());
    let closed = false;
    function finish(value, error) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      ws.close();
      if (error) reject(error);
      else resolve(value);
    }
    const timer = setTimeout(() => finish(null, issue("timeout", "انتهت مهلة الاتصال بالخادم.")), ms);
    ws.onopen = () => {
      try {
        ws.send(typeof data === "string" ? data : JSON.stringify(data));
      } catch {
        finish(null, issue("disconnected", "تعذّر إرسال الطلب."));
      }
    };
    ws.onmessage = (e) => {
      try {
        const v = JSON.parse(e.data);
        if (data.op === "round" && !v.error) {
          if (v.granted !== true) return finish(null, issue("format", "تعذّر بدء الجولة."));
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          ws.onmessage = ws.onclose = ws.onerror = null;
          return resolve(ws);
        }
        finish(v, v.error ? v : null);
      } catch {
        finish(null, issue("format", "تعذّر قراءة رد الخادم."));
      }
    };
    ws.onclose = ws.onerror = () =>
      finish(null, issue("disconnected", "انقطع الاتصال بخادم الاجتماع. تحقق من تشغيله."));
  });
}
function snapshot() {
  return rooms.map(({ draft, files, ...a }) => ({ ...a, selectedForVisit: a.id === r().id }));
}
let nearlyFull = false;
let attemptedSave = null,
  recovering = false,
  // The meetings exactly as the program last confirmed them. Merging starts from here.
  synced = "[]";
function persist() {
  if (!ready) return Promise.resolve(false);
  queued = true;
  if (saveIssue || persisting) return persisting || Promise.resolve(false);
  persisting = (async () => {
    let merges = 0;
    while (queued && !saveIssue) {
      queued = false;
      try {
        const wire = JSON.stringify({ op: "save", rooms: snapshot(), rev, writer: windowWriter });
        if (new TextEncoder().encode(wire).length > 7000000)
          throw issue("size", "بلغ السجل حد التخزين. نزّل نسختك، ثم احذف اجتماعًا قديمًا من خياراته.");
        attemptedSave = wire;
        // A phone may need a while to send a long history.
        const ack = await request(wire, phone ? 45000 : 12000);
        if (ack.rev !== rev + 1) throw issue("save", "لم يؤكّد الخادم حفظ الاجتماع.");
        rev = ack.rev;
        synced = wire;
        attemptedSave = null;
        if (wire.length > 3000000 && !nearlyFull && new TextEncoder().encode(wire).length > 6000000) {
          nearlyFull = true;
          toast(
            T(
              "سجل الاجتماعات قارب يمتلي. صدّر الاجتماعات القديمة ثم احذفها.",
              "The meeting history is almost full. Export old meetings, then delete them.",
            ),
          );
        }
      } catch (e) {
        queued = true;
        if (e.code === "conflict" && merges++ < 3 && (await mergeLatest())) continue;
        saveIssue = fail(e);
        showSave();
      }
    }
    return !saveIssue;
  })().finally(() => {
    persisting = null;
    showSave();
    if (queued && !saveIssue) void persist();
    else void catchUp();
  });
  showSave();
  return persisting;
}
function showSave() {
  const notice = toastNode();
  if ((saveIssue || persisting) && notice?.dataset.kind === "recovery") {
    clearTimeout(timer);
    notice.hidden = true;
    notice.textContent = "";
  }
  const el = $("#notice");
  if (!el) return;
  el.hidden = !saveIssue;
  el.innerHTML = !saveIssue
    ? ""
    : `<strong>${T("توقف الحفظ", "Save paused")}</strong><span>${esc(message(saveIssue))}</span>${hasDraftFiles() ? `<small>${T("التنزيل يحفظ أسماء المرفقات فقط. أعد إرفاقها بعد فتح التطبيق.", "Only attachment names are exported. Reattach files after reopening.")}</small>` : ""}<div class="row">${btn(T("استعادة الاتصال", "Reconnect"), "recover()", "outline")}${btn(T("تنزيل نسختي", "Export my copy"), "exportState()")}</div>`;
  syncControls();
}
async function recover() {
  if (recovering || !saveIssue) return;
  recovering = true;
  const button = $("#notice .outline");
  if (button) button.disabled = true;
  try {
    const fresh = await request({ op: "load", writer: windowWriter });
    // The other device is in the middle of a round. This resumes by itself when it ends.
    if (fresh.busy) throw saveIssue;
    if (fresh.rev !== rev) {
      // A lost acknowledgement is safe only if both sides have exactly the same data.
      if (
        !attemptedSave ||
        fresh.rev !== rev + 1 ||
        stable(fresh.rooms) !== stable(JSON.parse(attemptedSave).rooms)
      ) {
        if (current)
          throw issue("conflict", "تم تعديل السجل في نافذة ثانية. نزّل نسختك قبل إعادة تحميل الصفحة.");
        merge(fresh);
      } else {
        rev = fresh.rev;
        synced = attemptedSave;
      }
    }
    attemptedSave = null;
    saveIssue = null;
    showSave();
    if ((await persist()) && !saveIssue && !persisting)
      toast(T("عاد الاتصال", "Reconnected"), "recovery");
  } catch (e) {
    saveIssue = fail(e);
    showSave();
  } finally {
    recovering = false;
    if (button && button.isConnected) button.disabled = false;
  }
}
function stable(o) {
  return JSON.stringify(o, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
function fileDownload(name, content, type) {
  // The desktop window asks where to save. A browser and the phone have their own downloads.
  if (window.meetingDesktop && window.ipc)
    return window.ipc.postMessage(
      "save:" + JSON.stringify({ name, text: content, lang: T("ar", "en") }),
    );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2500);
}

// Preserve drafts separately. A delayed failure must not overwrite later edits or merge recipients.
// Like the active draft, queued text stays in memory and is included only in an explicit recovery export.
const pendingDrafts = new WeakMap();
const voteDrafts = new WeakMap();
function hasDraftFiles() {
  return rooms.some(
    (room) => room.files?.length || pendingDrafts.get(room)?.some((item) => item.files?.length),
  );
}
function unsent(room) {
  return !!(
    hasText(room.draft) ||
    room.files?.length ||
    pendingDrafts.get(room)?.length ||
    voteDrafts.has(room)
  );
}
function restoreDraft(room, item) {
  room.draft = item.draft;
  room.files = item.files;
  if (r() !== room) return;
  const box = $("#message");
  box.value = room.draft;
  box.oninput();
  fileBar();
}
function swapDraft() {
  const room = r(),
    drafts = pendingDrafts.get(room);
  if (!drafts?.length || current || committing || loadingFiles || rec) return;
  const next = drafts.shift();
  if (hasText(room.draft) || room.files.length) drafts.push({ draft: room.draft, files: room.files });
  restoreDraft(room, next);
  $("#message").focus();
}
function keepFailedDraft(room, item) {
  if (!hasText(room.draft) && !room.files.length) return restoreDraft(room, item);
  const drafts = pendingDrafts.get(room) || [];
  drafts.unshift(item);
  pendingDrafts.set(room, drafts);
  if (r() === room) fileBar();
}
function draftCopy(room) {
  const { files, ...copy } = room;
  if (files.length) copy.attachments = files.map((f) => f.name);
  if (voteDrafts.has(room)) copy.pollDraft = voteDrafts.get(room);
  const queue = pendingDrafts.get(room);
  if (queue?.length)
    copy.unsentDrafts = queue.map((item) => ({
      draft: item.draft,
      attachments: item.files.map((f) => f.name),
    }));
  return copy;
}

function blindVoteInProgress() {
  return rooms.some((room) => room.log.some((a) => a.blind && a.votes?.some((v) => v.pending)));
}
function syncExport() {
  const controls = document.querySelectorAll('[onclick="exportState()"]');
  if (!controls.length) return;
  const paused = blindVoteInProgress();
  for (const b of controls) {
    b.disabled = paused;
    if (paused) b.title = T("متاح بعد اكتمال التصويت المستقل.", "Available when the blind vote ends.");
    else b.removeAttribute("title");
  }
  const notice = $("#exportWait");
  if (notice) notice.hidden = !paused;
}
function exportState() {
  if (blindVoteInProgress()) return;
  fileDownload("meetings-local.json", JSON.stringify(rooms.map(draftCopy), null, 2), "application/json");
}
function modelStatus() {
  if (scanning) return T("جارٍ تحديث النماذج…", "Refreshing models…");
  if (!info.some(availableModel))
    return T("لا توجد نماذج متاحة. افتح الحسابات.", "No models found. Check Accounts.");
  const missing = Object.keys(catalogErrors).filter(
    (k) =>
      (k !== "Muse" && catalogErrors[k]?.code !== "install") ||
      r().members.some((i) => info[i]?.provider === k),
  );
  return missing.length
    ? T("تعذّر تحديث ", "Could not refresh ") + missing.map((k) => providerNames[k]).join(", ")
    : "";
}
// One inventory request at a time. Multiple sends while an inactive slot is
// being verified must never turn into duplicate provider submissions.
let inventoryRequest = null;
function refresh() {
  if (isolated) return Promise.resolve();
  if (!inventoryRequest)
    inventoryRequest = refreshInventory().finally(() => {
      inventoryRequest = null;
    });
  return inventoryRequest;
}
function needsCodexCheck(indices) {
  return !isolated && indices.some((i) => info[i]?.provider === "Codex" && !info[i].active);
}
async function refreshInventory() {
  scanning = true;
  syncControls();
  if (dlg.open && dlg.classList.contains("settings") && page === 2) settings(2);
  try {
    const data = await request({ op: "refresh" });
    if (!Array.isArray(data.models)) throw Error("Model catalog unavailable");
    info = data.models;
    confirmed = data.confirmed || {};
    catalogErrors = data.errors || {};
    host = { ...host, ...data.host };
    if (!r().members.length && !r().log.length && r().autoMembers) {
      r().members = defaultMembers();
      if (!r().members.length) {
        let i = info.findIndex(availableModel);
        if (i !== -1) r().members = [i];
      }
      if (r().members.length) delete r().autoMembers;
    }
  } catch (e) {
    toast(message(e));
    catalogErrors = Object.fromEntries(Object.keys(providerNames).map((n) => [n, fail(e)]));
  } finally {
    scanning = false;
    side();
    if (!r().log.length) render(true);
    syncControls();
    if (dlg.open && dlg.classList.contains("settings") && page === 2) settings(2);
    if (dlg.open && $("#modelProvider")) add();
  }
}
window.addEventListener("beforeunload", (e) => {
  if (
    !isolated &&
    !desktopClosing &&
    (saveIssue || persisting || current || rec || loadingFiles || rooms.some(unsent))
  ) {
    e.preventDefault();
    e.returnValue = true;
  }
});
