// The same meetings can be open on the computer and on the phone. This keeps the two in step,
// keeps the phone awake during a round, and holds the Phone section of Settings.
let latest = null,
  feedSocket = null,
  feedRetry,
  catchRetry,
  // "soft" for the first moments without the computer, then "hard".
  lost = "",
  adopting = false,
  awake = null,
  hiddenAt = 0;
function awayReason() {
  if (lost === "soft") return T("جارٍ الاتصال بالكمبيوتر…", "Connecting to the computer…");
  if (lost) return T("انقطع الاتصال بالكمبيوتر. يحاول من جديد…", "Lost the computer. Trying again…");
  if (latest?.busy)
    return phone
      ? T(
          "جولة شغّالة على الكمبيوتر. تقدر ترسل إذا خلصت.",
          "A round is running on the computer. You can send when it ends.",
        )
      : T(
          "جولة شغّالة من نافذة أو جهاز ثاني. تقدر ترسل إذا خلصت.",
          "A round is running in another window or device. You can send when it ends.",
        );
  return "";
}
// The other device saved something this page does not show yet. A save of its own is announced before
// it is acknowledged, so that does not count.
const behind = () => !!latest && latest.rev > rev && !persisting && !queued && !current;
const outdated = () =>
  awayReason() ||
  T(
    "وصلت تغييرات من الجهاز الثاني. راجعها وأعد المحاولة.",
    "Changes arrived from the other device. Check them and try again.",
  );
function follow() {
  clearTimeout(feedRetry);
  if (isolated || feedSocket) return;
  const ws = (feedSocket = new WebSocket(socketURL()));
  ws.onopen = () => ws.send(JSON.stringify({ op: "watch", writer: windowWriter }));
  ws.onmessage = (e) => {
    const v = JSON.parse(e.data);
    if (feedSocket !== ws || !Number.isInteger(v.rev)) return;
    lost = "";
    latest = v;
    syncControls();
    // Finish an interrupted or overtaken save without asking.
    if (!v.busy && ["disconnected", "timeout", "conflict"].includes(saveIssue?.code)) void recover();
    void catchUp();
  };
  ws.onclose = () => {
    if (feedSocket !== ws) return;
    feedSocket = null;
    // What the phone knows is out of date from here until the next message.
    if (phone && !lost) setLost("soft");
    feedRetry = setTimeout(reconnect, 1500);
  };
}
function setLost(state) {
  lost = state;
  if (ready) syncControls();
}
async function reconnect() {
  if (phone) {
    try {
      const page = await fetch("/", { method: "HEAD", cache: "no-store" });
      // Unpaired from the computer. The locked page explains what to do.
      if (page.status === 401) return location.reload();
    } catch {
      setLost("hard");
    }
  }
  follow();
}
const settled = () =>
  ready &&
  !current &&
  !persisting &&
  !queued &&
  !saveIssue &&
  !rec &&
  !loadingFiles &&
  !committing &&
  !dlg.open &&
  !document.querySelector("dialog.confirmAction[open]");
// Take over what the other device saved, but never in the middle of something here.
async function catchUp() {
  clearTimeout(catchRetry);
  if (!behind() || latest.busy || isolated) return;
  if (!adopting && settled()) {
    adopting = true;
    try {
      const v = await request({ op: "load", writer: windowWriter }, 14000);
      if (Number.isInteger(v.rev) && v.rev > rev && settled()) adopt(v);
    } catch {
    } finally {
      adopting = false;
    }
  }
  if (behind()) catchRetry = setTimeout(catchUp, 500);
}
// Meetings from early versions have no id. Both devices must give them the same one.
const named = (list) => list.map((room, i) => (room.id ? room : { ...room, id: "room-" + i }));
function take(v, confirmed = v.rooms) {
  const text = JSON.stringify({ rooms: named(confirmed) }),
    models = info;
  info = v.models;
  let next;
  try {
    next = named(v.rooms).map(normalize);
  } catch (e) {
    info = models;
    throw e;
  }
  rooms = next;
  rev = v.rev;
  synced = text;
  if (!rooms.length) rooms.push(starter());
}
function starter() {
  const room = blank(T("اجتماع بلا عنوان", "Untitled meeting"), defaultMembers());
  room.untitled = true;
  room.autoMembers = !room.members.length;
  return room;
}
function adopt(v, confirmed) {
  const open = r(),
    old = new Map(rooms.map((room) => [room.id, room])),
    typing = document.activeElement?.id === "message",
    atEnd = followFeed;
  take(v, confirmed);
  // Unsent text belongs to this device. Move it onto the fresh copy of the same meeting.
  for (const room of rooms) {
    const mine = old.get(room.id);
    if (!mine) continue;
    room.draft = mine.draft;
    room.files = mine.files;
    for (const store of [pendingDrafts, voteDrafts])
      if (store.has(mine)) store.set(room, store.get(mine));
  }
  const at = rooms.findIndex((room) => room.id === open.id);
  index = Math.max(0, at);
  // Open participant sessions stay useful only if this meeting merely grew.
  const past = open.log.length;
  if (at < 0 || stable(open.log) !== stable(r().log.slice(0, past))) closeAll();
  preserve();
  // The meeting was removed on the other device. What was being typed here moves to this one.
  if (at < 0 && (hasText(open.draft) || open.files.length))
    keepFailedDraft(r(), { draft: open.draft, files: open.files });
  if (atEnd) followLatest();
  if (typing) $("#message").focus({ preventScroll: true });
}

// Both devices changed something since they last agreed. Every change is kept. Only when both changed
// the very same setting does the device that saves last decide.
const equal = (a, b) => stable(a) === stable(b);
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function mergeValue(base, mine, theirs) {
  if (equal(mine, base) || equal(mine, theirs)) return theirs;
  if (equal(theirs, base)) return mine;
  if ([base, mine, theirs].every(isObject)) return mergeFields(base, mine, theirs);
  if (
    [base, mine, theirs].every((v) => typeof v === "string") &&
    mine.startsWith(base) &&
    theirs.startsWith(base)
  )
    return theirs + mine.slice(base.length);
  if ([base, mine, theirs].every(Array.isArray) && [...mine, ...theirs].every(Number.isInteger))
    return [
      ...theirs.filter((v) => mine.includes(v) || !base.includes(v)),
      ...mine.filter((v) => !base.includes(v) && !theirs.includes(v)),
    ];
  return mine;
}
function mergeFields(base, mine, theirs) {
  const out = {};
  for (const name of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value =
      name === "log" || name === "audit"
        ? mergeLog(base[name] || [], mine[name] || [], theirs[name] || [])
        : mergeValue(base[name], mine[name], theirs[name]);
    if (value !== undefined) out[name] = value;
  }
  return out;
}
function mergeLog(base, mine, theirs) {
  const n = base.length;
  if (mine.length < n || theirs.length < n) return mergeValue(base, mine, theirs);
  // Entries point at their question by position. Mine move down by what the other device added.
  const shift = theirs.length - n;
  const moved = mine.slice(n).map((entry) => {
    if (!isObject(entry)) return entry;
    const copy = { ...entry };
    if (copy.source >= n) copy.source += shift;
    if (copy.contextEnd > n) copy.contextEnd += shift;
    return copy;
  });
  return [
    ...base.map((entry, i) => mergeValue(entry, mine[i], theirs[i])),
    ...theirs.slice(n),
    ...moved,
  ];
}
function mergeRooms(base, mine, theirs) {
  const byId = (list) => new Map(list.map((room) => [room.id, room])),
    before = byId(base),
    here = byId(mine),
    there = byId(theirs);
  // Which meeting is open is remembered per device and is not a change to the meeting.
  const touched = (room, old) =>
    !equal({ ...room, selectedForVisit: 0 }, { ...old, selectedForVisit: 0 });
  const kept = theirs
    .filter((room) => here.has(room.id) || !before.has(room.id) || touched(room, before.get(room.id)))
    .map((room) =>
      here.has(room.id) ? mergeFields(before.get(room.id) || {}, here.get(room.id), room) : room,
    );
  const added = mine.filter(
    (room) => !there.has(room.id) && (!before.has(room.id) || touched(room, before.get(room.id))),
  );
  return [...added, ...kept];
}
function merge(fresh) {
  // Compare like with like. Loading fills in settings that older meetings lack.
  const tidy = (list) =>
    named(list)
      .map(normalize)
      .map(({ draft, files, ...room }) => room);
  const base = tidy(JSON.parse(synced).rooms),
    theirs = tidy(structuredClone(fresh.rooms));
  adopt({ ...fresh, rooms: mergeRooms(base, snapshot(), theirs) }, fresh.rooms);
}
async function mergeLatest() {
  if (current) return false;
  try {
    const fresh = await request({ op: "load", writer: windowWriter }, 14000);
    if (!Number.isInteger(fresh.rev) || current) return false;
    if (fresh.rev !== rev) merge(fresh);
    return true;
  } catch {
    return false;
  }
}
dlg.addEventListener("close", () => void catchUp());

// The first visit starts with the owner's name, language and look instead of the defaults.
function borrowPreferences() {
  try {
    if (localStorage.getItem(key) || !phone.preferences) return false;
    localStorage.setItem(key, JSON.stringify(phone.preferences));
    location.reload();
    return true;
  } catch {
    return false;
  }
}

// A round lives as long as this page is connected, so the screen must not switch off meanwhile.
async function stayAwake() {
  if (!phone || !current || awake || document.visibilityState !== "visible") return;
  try {
    const lock = await navigator.wakeLock?.request("screen");
    if (!lock) return;
    awake = lock;
    lock.addEventListener("release", () => {
      if (awake === lock) awake = null;
    });
    if (!current) letSleep();
  } catch {}
}
function letSleep() {
  void awake?.release();
  awake = null;
}
document.addEventListener("visibilitychange", () => {
  if (!ready || isolated) return;
  if (document.visibilityState !== "visible") {
    hiddenAt = Date.now();
    return;
  }
  void stayAwake();
  // After a pause the old connection may be dead without knowing it. Ask again on a new one.
  if (phone && !current && Date.now() - hiddenAt > 5000) {
    const old = feedSocket;
    feedSocket = null;
    old?.close();
    setLost("soft");
  }
  if (!feedSocket) follow();
  void catchUp();
});

function phoneProject(room) {
  const name = room.project?.path.split(/[\\/]/).pop();
  modal(
    T("مجلد المشروع", "Project folder"),
    (name
      ? `<bdi class="path">${esc(name)}</bdi><small>${room.project.edit ? T("مراجعة كل تعديل", "Review each edit") : T("قراءة فقط", "Read only")}</small>`
      : "") +
      `<p>${T("ربط المجلدات وتغيير صلاحيتها من الكمبيوتر فقط.", "Folders are linked and their permission changed on the computer only.")}</p>` +
      (name ? btn(T("فصل المشروع", "Unlink project"), "assignProject(null)", "danger") : ""),
  );
}

// Settings > Phone
let phoneState = null,
  invite = null,
  phonePoll;
function phonePanel() {
  if (isolated) return `<p>${T("غير متاح في جلسات الفحص.", "Unavailable in test sessions.")}</p>`;
  if (phone)
    return `<div class="phoneCard"><p>${T("هذا الجوال مربوط بالكمبيوتر. يعمل ما دام Meeting Room مفتوحًا عليه.", "This phone is paired. It works while Meeting Room is open on the computer.")}</p>
 <p class="dim">${T("لفتحه كتطبيق، اختر «الإضافة إلى الشاشة الرئيسية» من قائمة المتصفح.", "To open it like an app, choose “Add to Home screen” in the browser menu.")}</p>
 <p class="dim">${T("أبقِ الصفحة مفتوحة أثناء الردود. تبقى الشاشة مضاءة حتى تنتهي الجولة.", "Keep this page open during replies. The screen stays on until the round ends.")}</p>
 <div>${btn(T("فك ربط هذا الجوال", "Unpair this phone"), "leavePhone()", "danger")}</div></div>`;
  return `<div id="phoneAccess">${phoneMarkup()}</div>`;
}
function phoneProblem(s) {
  return {
    missing: T(
      "لم نجد Tailscale على هذا الكمبيوتر. ثبّته وسجّل الدخول، ثم شغّل «الدخول من الجوال» مرة ثانية.",
      "Tailscale was not found on this computer. Install it and sign in, then turn this on again.",
    ),
    stopped: T("Tailscale متوقف أو لم يُسجّل الدخول إليه.", "Tailscale is stopped or signed out."),
    https: T(
      "فعّل MagicDNS وHTTPS Certificates من صفحة DNS في لوحة Tailscale.",
      "Turn on MagicDNS and HTTPS Certificates on the DNS page of the Tailscale admin console.",
    ),
    consent: T(
      "يطلب Tailscale موافقتك مرة واحدة. افتح هذا الرابط في متصفحك:",
      "Tailscale needs your approval once. Open this link in your browser:",
    ),
    port: T(
      "تعذّر حجز عنوان في Tailscale. يحاول من جديد…",
      "Could not reserve a Tailscale address. Trying again…",
    ),
    lost: T("انقطع Tailscale. يحاول من جديد…", "Tailscale was interrupted. Trying again…"),
  }[s.problem];
}
function ago(seconds) {
  const m = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  const format = new Intl.RelativeTimeFormat(T("ar-u-nu-latn", "en"), { numeric: "auto" });
  return m < 60
    ? format.format(-m, "minute")
    : m < 1440
      ? format.format(-Math.round(m / 60), "hour")
      : format.format(-Math.round(m / 1440), "day");
}
function phoneMarkup() {
  const s = phoneState;
  if (!s) return `<p class="dim">${T("جارٍ التحقق…", "Checking…")}</p>`;
  const name = T("الدخول من الجوال", "Phone access");
  let html = field(
    name,
    btn(sw(s.on), `phoneAction('${s.on ? "off" : "on"}')`, "", name),
    T(
      "يفتح لأجهزة حسابك في Tailscale التي تربطها أنت. يتوقف عند إغلاق البرنامج.",
      "Opens only for devices on your Tailscale account that you pair. Stops when the app closes.",
    ),
  );
  if (!s.on)
    html += `<p class="dim">${T("عند أول تشغيل يُسجَّل اسم هذا الكمبيوتر في Tailscale في سجل شهادات عام على الإنترنت. الاسم وحده، ولا يمكن لأحد الدخول به.", "The first start records this computer's Tailscale name in a public certificate log. Only the name, and nobody can sign in with it.")}</p>`;
  else if (s.state === "starting") html += `<p role="status">${T("جارٍ التشغيل…", "Starting…")}</p>`;
  else if (s.state === "error")
    html += `<p role="alert" class="err">${phoneProblem(s) || T("تعذّر التشغيل.", "Could not start.")}</p>${s.help ? `<p class="origin"><bdi dir="ltr">${esc(s.help)}</bdi></p>` : ""}`;
  else {
    const q = invite;
    html +=
      '<div class="phoneCard">' +
      (q
        ? `<ol><li>${T("شغّل Tailscale على جوالك بنفس الحساب.", "Turn on Tailscale on your phone, with the same account.")}</li><li>${T("صوّر الباركود بكاميرا الجوال.", "Scan this code with the phone's camera.")}</li></ol>
 <svg class="qr" role="img" aria-label="${T("باركود الربط", "Pairing code")}" viewBox="-4 -4 ${q.size + 8} ${q.size + 8}" shape-rendering="crispEdges"><path fill="#000" d="${esc(q.path)}"/></svg>
 <small role="status">${T("يعمل مرة واحدة، وينتهي بعد", "Works once, expires in")} <bdi dir="ltr" id="inviteTime"></bdi></small>
 <div class="row">${btn(T("نسخ الرابط", "Copy link"), "copyInvite()", "outline")}${btn(T("إلغاء", "Cancel"), "phoneAction('cancel')")}</div>`
        : `<p class="origin">${T("العنوان", "Address")} <bdi dir="ltr">${esc(s.url)}</bdi></p>
 <div>${btn(ic("phone") + T("ربط جوال", "Pair a phone"), "pairPhone()", "primary")}</div>`) +
      "</div>";
  }
  if (s.devices.length)
    html +=
      `<div class="phoneCard"><strong>${T("الأجهزة المربوطة", "Paired devices")}</strong>` +
      s.devices
        .map(
          (d) =>
            `<div class="between device"><div><bdi>${esc(d.name)}</bdi><small class="${d.online ? "online" : ""}">${d.online ? T("متصل الآن", "Connected now") : T("آخر دخول ", "Last opened ") + ago(d.seen)}</small></div>${btn(T("إلغاء الربط", "Unpair"), `unpair('${esc(d.id)}')`, "danger", "", T("إلغاء ربط ", "Unpair ") + d.name)}</div>`,
        )
        .join("") +
      "</div>";
  return html;
}
const inviteLeft = () => Math.max(0, Math.ceil((invite.until - Date.now()) / 1000));
function showPhone(state) {
  const box = $("#phoneAccess");
  if (!box) return;
  // A new device in the list means the code on screen was just used.
  if (invite && state.devices.some((d) => !invite.known.includes(d.id))) {
    invite = null;
    toast(T("تم ربط الجوال", "Phone paired"));
  }
  if (invite && (!inviteLeft() || state.state !== "on")) invite = null;
  phoneState = state;
  const html = phoneMarkup();
  // Only the countdown moves every second. The rest is redrawn when it changes.
  if (box.dataset.last === html) return countdown();
  const focused = box.contains(document.activeElement) && document.activeElement.getAttribute("onclick");
  box.innerHTML = html;
  box.dataset.last = html;
  if (focused)
    [...box.querySelectorAll("button")].find((b) => b.getAttribute("onclick") === focused)?.focus();
  countdown();
}
function countdown() {
  const slot = $("#inviteTime");
  if (slot && invite) slot.textContent = stamp(inviteLeft());
}
async function phoneStatus() {
  clearTimeout(phonePoll);
  if (phone || isolated || !$("#phoneAccess")) {
    invite = null;
    return;
  }
  try {
    showPhone(await request({ op: "remote", action: "status" }, 8000));
  } catch {}
  phonePoll = setTimeout(phoneStatus, 1000);
}
async function phoneAction(action, more = {}) {
  if (action === "cancel" || action === "off") invite = null;
  try {
    showPhone(await request({ op: "remote", action, ...more }, 14000));
  } catch (e) {
    toast(message(e));
  }
}
async function pairPhone() {
  try {
    const known = phoneState.devices.map((d) => d.id),
      q = await request({ op: "remote", action: "pair" }, 8000);
    invite = { ...q, known, until: Date.now() + q.seconds * 1000 };
    showPhone(phoneState);
  } catch (e) {
    toast(message(e));
  }
}
async function copyInvite() {
  try {
    await navigator.clipboard.writeText(invite.url);
    toast(T("تم النسخ. أرسله لجوالك أنت فقط.", "Copied. Send it only to your own phone."));
  } catch {
    toast(T("تعذّر النسخ. صوّر الباركود.", "Could not copy. Scan the code."));
  }
}
async function unpair(id) {
  const name = phoneState.devices.find((d) => d.id === id)?.name || "";
  if (
    await confirmAction(
      T(
        `يتوقف دخول ${name} فورًا. لإعادته صوّر باركودًا جديدًا.`,
        `${name} loses access at once. Scan a new code to restore it.`,
      ),
      T("إلغاء الربط", "Unpair"),
    )
  )
    await phoneAction("remove", { id });
}
async function leavePhone() {
  if (
    !(await confirmAction(
      T(
        "فك ربط هذا الجوال؟ لإعادته صوّر باركودًا جديدًا من الكمبيوتر.",
        "Unpair this phone? Scan a new code on the computer to restore it.",
      ),
      T("فك الربط", "Unpair"),
    ))
  )
    return;
  // The computer closes this connection as it forgets the phone, so either outcome is an answer.
  await request({ op: "remote", action: "leave" }, 8000).catch(() => {});
  location.replace("/");
}
